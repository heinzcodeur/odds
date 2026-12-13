import { footballScores } from './jour2foot/football-scores.js';
import { validateCombinedTickets } from './src/utils/combinedBets.js';
import { fetchAndSaveToday, localDateKey } from './jour2foot/footapi-daily.js';
import { handleProfiles, profileRevision } from './profiles.js';
import { kickoffTransitions, kickoffWindow, openScheduledKickoffs, parseKickoffState, prepareKickoffs, watchListedMatches } from './kickoff.js';
import { authorize } from './auth.js';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { createPool } from 'mysql2/promise';
import { MATCH_SPORTS, calculatePnL, participantNameKey, TOTAL_WIN_EXIT_ODDS } from './src/utils/betting.js';

config({ path: fileURLToPath(new URL('./.env', import.meta.url)) });

const pool = createPool({
  user: process.env.MYSQL_USER ?? 'root',
  password: process.env.MYSQL_PASSWORD ?? '',
  database: process.env.MYSQL_DATABASE ?? 'odds',
  ...(process.env.MYSQL_HOST
    ? { host: process.env.MYSQL_HOST, port: Number(process.env.MYSQL_PORT ?? 3306) }
    : { socketPath: process.env.MYSQL_SOCKET ?? '/tmp/mysql.sock' }),
  ...(process.env.MYSQL_TLS === 'true' && {
    ssl: {
      rejectUnauthorized: true,
      verifyIdentity: true,
      ...(process.env.MYSQL_CA_PEM && { ca: process.env.MYSQL_CA_PEM }),
    },
  }),
  charset: 'UTF8MB4_UNICODE_CI',
  timezone: 'Z',
  dateStrings: true,
  connectionLimit: 4,
});

async function transaction(write, callback) {
  const connection = await pool.getConnection();
  try {
    if (write) {
      await connection.beginTransaction();
      const [settings] = await connection.query('SELECT id FROM settings WHERE id=1 FOR UPDATE');
      if (!settings.length) throw new Error('Importez les données OddsBoost dans MySQL.');
    } else {
      await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
      await connection.query('START TRANSACTION WITH CONSISTENT SNAPSHOT');
    }
    const result = await callback(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function getState(connection) {
  const [[settings]] = await connection.query('SELECT * FROM settings WHERE id=1');
  if (!settings) throw new Error('Importez les données OddsBoost dans MySQL.');

  const [matches] = await connection.query(`SELECT m.id, m.sport, m.home_team_id AS homeTeamId,
    m.away_team_id AS awayTeamId, h.name AS homeTeam, a.name AS awayTeam,
    COALESCE(m.match_date, '') AS matchDate,
    COALESCE(TIME_FORMAT(m.match_time, IF(SECOND(m.match_time)=0, '%H:%i', '%H:%i:%s')), '') AS matchTime
    FROM matches m JOIN teams h ON h.id=m.home_team_id JOIN teams a ON a.id=m.away_team_id
    ORDER BY m.match_date DESC, m.created_at DESC, m.id`);
  const matchesById = new Map(matches.map((match) => {
    match.markets = [];
    return [match.id, match];
  }));
  const [quotes] = await connection.query(`SELECT mm.match_id, mm.market_id AS id, COALESCE(mm.name_override, m.name) AS name,
    mm.back_odds AS backOdds, mm.lay_odds AS layOdds FROM match_markets mm
    JOIN markets m ON m.id=mm.market_id
    WHERE mm.display_order IS NOT NULL ORDER BY mm.match_id, mm.display_order`);
  for (const { match_id, ...market } of quotes) matchesById.get(match_id).markets.push(market);

  const [marketCatalog] = await connection.query('SELECT id, name, sport FROM markets ORDER BY name, id');
  const [teamCatalog] = await connection.query('SELECT id, name FROM teams ORDER BY name, id');
  const selectedMatch = matchesById.get(settings.selected_match_id);
  const { markets } = selectedMatch;
  const selectedMarket = markets.find((market) => market.id === settings.selected_market_id) ?? markets[0];
  if (!selectedMarket) throw new Error('Aucun marché disponible pour le match sélectionné.');

  const [positions] = await connection.query(`SELECT p.*, m.match_date, TIME_FORMAT(m.match_time, '%H:%i') AS match_time,
    h.name AS home_team, a.name AS away_team FROM positions p JOIN matches m ON m.id=p.match_id
    JOIN teams h ON h.id=m.home_team_id JOIN teams a ON a.id=m.away_team_id ORDER BY p.\`sequence\` DESC`);
  const activeBets = [];
  const closedBets = [];
  for (const bet of positions) {
    const createdAt = bet.created_at
      ? `${String(bet.created_at).replace(' ', 'T')}Z`
      : null;
    const position = {
      id: bet.id, type: bet.bet_type, tag: bet.tag, targetProfit: bet.target_profit ?? null, entryOdds: bet.entry_odds, stake: bet.stake, timestamp: bet.opened_at_label,
      ...(createdAt && { createdAt, openedAt: createdAt }),
      marketId: bet.market_id, marketName: bet.market_name_snapshot, categoryId: bet.category_id,
      matchId: bet.match_id, matchName: bet.match_name_snapshot || `${bet.home_team} vs ${bet.away_team}`,
      matchDate: bet.match_date_snapshot || bet.match_date || '',
      matchTime: bet.match_time_snapshot || bet.match_time || '',
      comment: bet.comment ?? '',
      ...(!createdAt && bet.id.startsWith('kickoff-') && { openedAt: bet.opened_at_label }),
    };
    if (bet.closed_at_label === null) activeBets.push({ ...position, cashoutOdds: bet.exit_odds });
    else closedBets.push({ ...position, closedAt: bet.closed_at_label, exitOdds: bet.exit_odds, finalPnL: bet.final_pnl });
  }
  const [[profileData]] = await connection.query("SELECT state_json FROM profiles WHERE id='main'");
  const personal = typeof profileData?.state_json === 'string' ? JSON.parse(profileData.state_json) : profileData?.state_json;
  return {
    combinedBets: personal?.combinedBets ?? [],
    bankroll: settings.bankroll, odds: selectedMarket.backOdds, backOdds: selectedMarket.backOdds,
    layOdds: selectedMarket.layOdds, market: selectedMarket.name, markets, marketCatalog, selectedMarketId: selectedMarket.id,
    elapsedMinutes: settings.elapsed_minutes, secondsLeft: settings.seconds_left, isRunning: Boolean(settings.is_running),
    betType: settings.bet_type, entryOdds: settings.entry_odds, stake: settings.stake,
    teams: [selectedMatch.homeTeam, selectedMatch.awayTeam], teamCatalog, matches, selectedMatchId: selectedMatch.id, activeBets, closedBets,
  };
}

function stateRevision(state) {
  // Clock ticks and independent participant additions can be saved by other screens.
  const { elapsedMinutes, secondsLeft, teamCatalog, ...sharedState } = state;
  return createHash('sha256').update(JSON.stringify(sharedState)).digest('hex');
}

function validNumber(value, fallback, min = 0) {
  const number = Number(value);
  return Number.isFinite(number) && number >= min ? number : fallback;
}

function mysqlDateTime(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 23).replace('T', ' ') : null;
}

function normalizeMarkets(source) {
  const markets = new Map();
  for (const [index, item] of (Array.isArray(source) ? source.slice(0, 30) : []).entries()) {
    const id = String(item.id ?? `market-${index + 1}`).slice(0, 80);
    const name = String(item.name ?? '').trim().slice(0, 80);
    if (!name || markets.has(id)) continue;
    markets.set(id, {
      id, name, backOdds: validNumber(item.backOdds, 1.25, 1.01), layOdds: validNumber(item.layOdds, 1.26, 1.01),
    });
  }
  return [...markets.values()];
}

async function upsert(connection, table, columns, records, mutable) {
  if (!records.length) return;
  const fields = columns.split(' ');
  const tuple = `(${fields.map(() => '?').join(',')})`;
  const update = mutable.split(' ').map((field) => `${field}=VALUES(${field})`).join(',');
  // Stay below the MySQL prepared statement parameter limit.
  for (let start = 0; start < records.length; start += 500) {
    const batch = records.slice(start, start + 500);
    await connection.execute(`INSERT INTO ${table} (${fields.join(',')}) VALUES
      ${batch.map(() => tuple).join(',')} ON DUPLICATE KEY UPDATE ${update}`, batch.flat());
  }
}

async function deleteMissing(connection, table, ids) {
  if (!ids.length) {
    await connection.query(`DELETE FROM ${table}`);
    return;
  }
  const [rows] = await connection.query(`SELECT id FROM ${table}`);
  const keptIds = new Set(ids);
  const removedIds = rows.map(({ id }) => id).filter((id) => !keptIds.has(id));
  for (let start = 0; start < removedIds.length; start += 500) {
    const batch = removedIds.slice(start, start + 500);
    const placeholders = batch.map(() => '?').join(',');
    await connection.execute(`DELETE FROM ${table} WHERE id IN (${placeholders})`, batch);
  }
}


async function saveState(connection, state, editingProfileId = null) {
  if (!state || typeof state !== 'object') throw new Error('État invalide');
  if (state.combinedBets !== undefined) validateCombinedTickets(state.combinedBets);
  // Shared matches and markets must retain links used by any profile's positions.
  const [profiles] = await connection.query("SELECT id, state_json FROM profiles WHERE id<>'main'");
  for (const { id: ownerId, state_json: raw } of profiles) {
    if (ownerId === editingProfileId) continue;
    const personal = typeof raw === 'string' ? JSON.parse(raw) : raw;
    for (const bet of [...(personal?.activeBets ?? []), ...(personal?.closedBets ?? [])]) {
      const match = state.matches?.find(({ id }) => id === bet.matchId);
      if (!match) throw new Error('Ce match est utilisé par les positions d’un autre profil.');
      if (state.catalogDeletions?.some((item) => item.type === 'market' && item.key === bet.marketId)) {
        throw new Error('Ce marché est utilisé par les positions d’un autre profil.');
      }
    }
  }
  const sourceMatches = Array.isArray(state.matches) && state.matches.length ? state.matches : [{
    id: 'legacy-match', homeTeam: state.teams?.[0] ?? 'Real Madrid', awayTeam: state.teams?.[1] ?? 'Manchester City',
  }];
  const matches = new Map(sourceMatches.slice(0, 500).map((item) => {
    const id = String(item.id ?? `match-${randomUUID()}`).slice(0, 80);
    return [id, {
      id, homeTeamId: String(item.homeTeamId ?? '').slice(0, 191), awayTeamId: String(item.awayTeamId ?? '').slice(0, 191),
      homeTeam: String(item.homeTeam ?? '').trim().slice(0, 60),
      awayTeam: String(item.awayTeam ?? '').trim().slice(0, 60),
      matchDate: String(item.matchDate ?? '').slice(0, 10),
      sport: Object.hasOwn(MATCH_SPORTS, item.sport) ? item.sport : null,
      matchTime: String(item.matchTime ?? '').slice(0, 10),
      markets: normalizeMarkets(item.markets),
    }];
  }));
  const selectedMatch = matches.get(String(state.selectedMatchId)) ?? matches.values().next().value;
  selectedMatch.markets = normalizeMarkets(state.markets);
  if (!selectedMatch.markets.length) selectedMatch.markets.push({
    id: 'default', name: String(state.market ?? 'Over 1.5 goals').slice(0, 80),
    backOdds: validNumber(state.backOdds ?? state.odds, 1.25, 1.01),
    layOdds: validNumber(state.layOdds, 1.26, 1.01),
  });
  const selectedMarket = selectedMatch.markets.find((item) => item.id === String(state.selectedMarketId)) ?? selectedMatch.markets[0];

  const [teams] = await connection.query('SELECT id, name FROM teams ORDER BY created_at, id');
  const teamIds = new Set(teams.map((team) => team.id));
  const teamsByName = new Map(teams.map((team) => [participantNameKey(team.name), team.id]));
  const ensureTeam = async (name, preferredId) => {
    if (!name) throw new Error('Saisissez les deux noms d’équipe.');
    const key = participantNameKey(name);
    if (teamsByName.has(key)) return teamsByName.get(key);
    const id = preferredId && !teamIds.has(preferredId) ? preferredId : `team-${randomUUID()}`;
    await connection.execute('INSERT INTO teams (id,name,created_at) VALUES (?,?,UTC_TIMESTAMP())', [id, name]);
    teamIds.add(id);
    teamsByName.set(key, id);
    return id;
  };

  for (const name of state.teamCatalogAdditions ?? []) {
    if (typeof name !== 'string' || !name.trim() || name.length > 60) {
      throw new Error('Nom de participant invalide.');
    }
    await ensureTeam(name.trim());
  }

  const matchRecords = [];
  const marketRecords = new Map();
  const marketKey = (matchId, marketId) => JSON.stringify([matchId, marketId]);
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  for (const match of matches.values()) {
    const homeTeamId = await ensureTeam(match.homeTeam, match.homeTeamId);
    const awayTeamId = await ensureTeam(match.awayTeam, match.awayTeamId);
    matchRecords.push([match.id, homeTeamId, awayTeamId, match.matchDate || null, match.matchTime || null, match.sport, now]);
    for (const [order, market] of match.markets.entries()) {
      marketRecords.set(marketKey(match.id, market.id), [match.id, market.id, market.name, order, market.backOdds, market.layOdds]);
    }
  }
  await upsert(connection, 'matches', 'id home_team_id away_team_id match_date match_time sport created_at', matchRecords,
    'home_team_id away_team_id match_date match_time sport');

  const categoryRecords = new Map();
  const positionRecords = new Map();
  const [settledRows] = await connection.query(`SELECT id, bet_type, entry_odds, stake, exit_odds, final_pnl
    FROM positions WHERE closed_at_label IS NOT NULL`);
  const settledPositions = new Map(settledRows.map((position) => [position.id, position]));
  function collectPosition(bet, closedAt) {
    const match = matches.get(String(bet.matchId)) ?? selectedMatch;
    const type = bet.type === 'BACK' ? 'BACK' : 'LAY';
    const entryOdds = validNumber(bet.entryOdds, 1.25, 1.01);
    const stake = validNumber(bet.stake, 1, 0.01);
    // An open position can store a manual quote before settlement.
    let exitOdds = closedAt === null ? validNumber(bet.cashoutOdds, null, 1.01) : null;
    if (closedAt !== null && bet.exitOdds !== null) {
      exitOdds = bet.exitOdds === TOTAL_WIN_EXIT_ODDS
        ? TOTAL_WIN_EXIT_ODDS : validNumber(bet.exitOdds, 1.25, 1.01);
    }
    const id = String(bet.id);
    const settled = settledPositions.get(id);
    // Keep historical results aligned with the amounts already credited.
    const sameSettlement = settled?.bet_type === type && settled.entry_odds === entryOdds
      && settled.stake === stake && settled.exit_odds === exitOdds;
    const finalPnL = closedAt === null ? null : sameSettlement && settled.final_pnl !== null
      ? settled.final_pnl : calculatePnL(type, entryOdds, exitOdds, stake);
    const marketId = String(bet.marketId ?? selectedMarket.id).slice(0, 191);
    const name = String(bet.marketName ?? selectedMarket.name).slice(0, 80);
    const categoryId = String(bet.categoryId ?? marketId).slice(0, 80);
    const family = categoryId.startsWith('over-') || name.toLowerCase().startsWith('over ') ? 'GOALS'
      : categoryId.startsWith('btts-') || name.toLowerCase().includes('both teams') ? 'BTTS' : 'CUSTOM';
    categoryRecords.set(categoryId, [categoryId, name, family]);
    const key = marketKey(match.id, marketId);
    if (!marketRecords.has(key)) marketRecords.set(key, [match.id, marketId, name, null, null, null]);
    positionRecords.set(id, [
      id, type, entryOdds, stake, String(bet.timestamp ?? ''), mysqlDateTime(bet.createdAt ?? bet.openedAt), match.id, marketId, categoryId, name,
      String(bet.matchName ?? `${match.homeTeam} vs ${match.awayTeam}`).slice(0, 130),
      String(bet.matchDate ?? match.matchDate).slice(0, 30), String(bet.matchTime ?? match.matchTime).slice(0, 10),
      closedAt, exitOdds, finalPnL, bet.tag === 'dry-run' ? 'dry-run' : 'prod',
      validNumber(bet.targetProfit, null, 0.01),
      typeof bet.comment === 'string' ? bet.comment.slice(0, 4000) : null,
    ]);
  }
  for (const bet of state.activeBets ?? []) collectPosition(bet, null);
  for (const bet of state.closedBets ?? []) collectPosition(bet, String(bet.closedAt ?? ''));

  const [catalog] = await connection.query('SELECT id, name, sport FROM markets');
  const names = new Map(catalog.map(({ id, name }) => [id, name]));
  const catalogSports = new Map(catalog.map(({ id, sport }) => [id, sport]));
  const catalogChanges = new Map();
  for (const { id, name, sport } of state.marketCatalogChanges ?? []) {
    if (typeof id !== 'string' || !id || id.length > 191 || typeof name !== 'string' || !name.trim() || name.length > 80) {
      throw new Error('Marché du catalogue invalide.');
    }
    if (sport != null && !Object.hasOwn(MATCH_SPORTS, sport)) throw new Error('Catégorie de marché invalide.');
    catalogChanges.set(id, [name.trim(), sport === undefined ? catalogSports.get(id) ?? null : sport]);
  }
  const previousNames = new Map(names);
  for (const [id, [name]] of catalogChanges) names.set(id, name);
  await upsert(connection, 'markets', 'id name sport',
    [...catalogChanges].map(([id, fields]) => [id, ...fields]), 'name sport');

  const newMarkets = [];
  const marketLinks = [...marketRecords.values()].map(([matchId, marketId, name, order, backOdds, layOdds]) => {
    if (!names.has(marketId)) {
      names.set(marketId, name);
      newMarkets.push([marketId, name]);
    }
    const usesCatalogName = name === names.get(marketId)
      || (catalogChanges.has(marketId) && name === previousNames.get(marketId));
    return [matchId, marketId, usesCatalogName ? null : name, order, backOdds, layOdds];
  });
  await upsert(connection, 'markets', 'id name', newMarkets, 'id');

  // Clear ranks before upserting to allow reordering without a unique-key collision.
  await connection.query('UPDATE match_markets SET display_order=NULL, back_odds=NULL, lay_odds=NULL WHERE display_order IS NOT NULL');
  await upsert(connection, 'match_markets', 'match_id market_id name_override display_order back_odds lay_odds', marketLinks,
    'name_override display_order back_odds lay_odds');
  await upsert(connection, 'position_categories', 'id name family', [...categoryRecords.values()], 'name family');
  const positionFields = 'bet_type entry_odds stake opened_at_label created_at match_id market_id category_id market_name_snapshot match_name_snapshot match_date_snapshot match_time_snapshot closed_at_label exit_odds final_pnl tag target_profit comment';
  const mutablePositionFields = positionFields.replace('created_at ', '');
  await upsert(connection, 'positions', `id ${positionFields}`, [...positionRecords.values()], mutablePositionFields);
  await deleteMissing(connection, 'positions', [...positionRecords.keys()]);
  await connection.execute(`UPDATE settings SET bankroll=?, elapsed_minutes=?, seconds_left=?, is_running=?,
    bet_type=?, entry_odds=?, stake=?, selected_match_id=?, selected_market_id=? WHERE id=1`, [
    validNumber(state.bankroll, 1000, -Infinity), validNumber(state.elapsedMinutes, 0),
    Math.min(600, Math.floor(validNumber(state.secondsLeft, 600))), state.isRunning ? 1 : 0,
    state.betType === 'BACK' ? 'BACK' : 'LAY', validNumber(state.entryOdds, 1.25, 1.01), validNumber(state.stake, 100, 0.01),
    selectedMatch.id, selectedMarket.id,
  ]);
  await connection.query(`DELETE mm FROM match_markets mm LEFT JOIN positions p
    ON p.match_id=mm.match_id AND p.market_id=mm.market_id
    WHERE mm.display_order IS NULL AND p.id IS NULL`);
  await deleteMissing(connection, 'matches', [...matches.keys()]);

  if (state.combinedBets !== undefined) {
    await connection.execute("UPDATE profiles SET state_json=JSON_SET(COALESCE(state_json,JSON_OBJECT()), '$.combinedBets', CAST(? AS JSON)) WHERE id='main'", [JSON.stringify(state.combinedBets)]);
  }

  for (const { type, key } of state.catalogDeletions ?? []) {
    if (typeof key !== 'string' || !key || key.length > 191) throw new Error('Suppression invalide.');
    if (type === 'market') {
      await connection.execute('DELETE FROM markets WHERE id=?', [key]);
      await connection.execute(`DELETE c FROM position_categories c LEFT JOIN positions p ON p.category_id=c.id
        WHERE c.id=? AND p.id IS NULL`, [key]);
    } else if (type === 'team') {
      await connection.execute('DELETE FROM teams WHERE name=?', [key]);
    } else {
      throw new Error('Type de suppression invalide.');
    }
  }
}

async function loadDailyFixtures(day, sport) {
  const schedule = await fetchAndSaveToday(sport, day);
  if (schedule.date !== day) throw new Error('Le jour a changé. Rechargez le calendrier.');
  const timeFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const now = Date.now() / 1000;
  const fixtures = schedule.events.filter((event) =>
    event.homeTeam?.name && event.awayTeam?.name && Number.isFinite(event.startTimestamp)
    && (sport !== 'basketball' || (event.startTimestamp > now && event.startTimestamp <= now + 86400))
  ).map((event) => ({
    id: `fixture-${event.id}`, sourceEventId: String(event.id), sport,
    homeTeam: event.homeTeam.name, awayTeam: event.awayTeam.name,
    matchDate: localDateKey(new Date(event.startTimestamp * 1000)),
    matchTime: timeFormat.format(new Date(event.startTimestamp * 1000)), startTimestamp: event.startTimestamp,
    country: event.country ?? '', competition: event.tournament?.uniqueTournament?.name ?? event.tournament?.name ?? '',
  }));
  return { date: day, fixtures };
}

async function dailyFixtures(sport) {
  const day = localDateKey();
  if (sport === 'basketball') return loadDailyFixtures(day, sport);
  return transaction(true, async (connection) => {
    await connection.execute('INSERT IGNORE INTO daily_fixture_cache (fixture_date) VALUES (?)', [day]);
    const [[cached]] = await connection.execute('SELECT payload FROM daily_fixture_cache WHERE fixture_date=? FOR UPDATE', [day]);
    let payload = typeof cached.payload === 'string' ? JSON.parse(cached.payload) : cached.payload;
    if (!Array.isArray(payload?.fixtures)) {
      payload = await loadDailyFixtures(day, sport);
      await connection.execute('UPDATE daily_fixture_cache SET payload=?, fetched_at=UTC_TIMESTAMP() WHERE fixture_date=?', [JSON.stringify(payload), day]);
    }
    return payload;
  });
}

const defaultFootballCompetitions = [
  'English Premier League', 'English League Championship', 'Spanish LALIGA', 'German Bundesliga', 'Italian Serie A',
];

const footballCompetitionAliases = new Map([
  ['premier league', 'english premier league'], ['championship', 'english league championship'],
  ['efl championship', 'english league championship'], ['liga', 'spanish laliga'],
  ['la liga', 'spanish laliga'], ['laliga', 'spanish laliga'], ['bundesliga', 'german bundesliga'],
  ['serie a', 'italian serie a'],
]);

function footballCompetitionKey(name) {
  const key = name.trim().toLowerCase().replace(/\s+/g, ' ');
  return footballCompetitionAliases.get(key) ?? key;
}

async function readFootballCompetitions() {
  const [[row]] = await pool.query("SELECT state_json FROM profiles WHERE id='main'");
  const state = typeof row?.state_json === 'string' ? JSON.parse(row.state_json) : row?.state_json;
  return state?.footballCompetitions ?? defaultFootballCompetitions;
}

export async function footballFixturesForAlert(from, to) {
  const days = [...new Set([localDateKey(from), localDateKey(to)])];
  const [competitions, ...schedules] = await Promise.all([
    readFootballCompetitions(), ...days.map((day) => loadDailyFixtures(day, 'football')),
  ]);
  const allowed = new Set(competitions.map(footballCompetitionKey));
  return schedules.flatMap(({ fixtures }) => fixtures).filter(({ competition, startTimestamp }) =>
    allowed.has(footballCompetitionKey(competition)) && startTimestamp * 1000 >= from.getTime() && startTimestamp * 1000 <= to.getTime()
  ).sort((a, b) => a.startTimestamp - b.startTimestamp);
}

export async function claimFootballAlertSlot(slot) {
  const [result] = await pool.execute(`UPDATE profiles
    SET state_json=JSON_SET(COALESCE(state_json, JSON_OBJECT()), '$.lastFootballSmsSlot', ?)
    WHERE id='main' AND COALESCE(JSON_UNQUOTE(JSON_EXTRACT(state_json, '$.lastFootballSmsSlot')), '') < ?`,
  [slot, slot]);
  return result.affectedRows === 1;
}

export function startDailyFootballRefresh() {
  const parisHour = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Europe/Paris' });
  let refreshedDay;
  let refreshing = false;
  async function refresh() {
    const now = new Date();
    const day = localDateKey(now);
    const hour = parisHour.formatToParts(now).find((part) => part.type === 'hour').value;
    if (refreshing || day === refreshedDay || Number(hour) < 10) return;
    refreshing = true;
    try {
      const schedule = await dailyFixtures('football');
      refreshedDay = schedule.date;
    } catch (error) {
      console.error('Calendrier de football indisponible :', error.message);
    } finally {
      refreshing = false;
    }
  }
  const timer = setInterval(refresh, 60_000);
  timer.unref();
  void refresh();
  return () => clearInterval(timer);
}

async function readBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 1_000_000) throw new Error('Requête trop volumineuse');
  }
  return JSON.parse(body || '{}');
}

function sendJson(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

function kickoffProfileState(shared, personal, profileId) {
  return profileId === 'main' ? shared : {
    ...shared, bankroll: personal.bankroll, activeBets: personal.activeBets,
    closedBets: personal.closedBets, combinedBets: personal.combinedBets ?? [],
  };
}

function kickoffRevision(state, profileId) {
  return profileId === 'main' ? stateRevision(state) : profileRevision(state);
}

async function kickoffProfile(connection, profileId) {
  const [[row]] = await connection.execute('SELECT state_json FROM profiles WHERE id=?', [profileId]);
  if (!row) throw new Error('Profil introuvable.');
  return parseKickoffState(row.state_json);
}

async function updateKickoffPlans(connection, profileId, plans) {
  await connection.execute(
    "UPDATE profiles SET state_json=JSON_SET(COALESCE(state_json,JSON_OBJECT()), '$.kickoffs', CAST(? AS JSON)) WHERE id=?",
    [JSON.stringify(plans), profileId],
  );
}

async function recordKickoffTransition(connection, personal, profileId, before, after, details) {
  const from = kickoffRevision(before, profileId);
  const to = kickoffRevision(after, profileId);
  if (from === to) return;
  await connection.execute(
    "UPDATE profiles SET state_json=JSON_SET(COALESCE(state_json,JSON_OBJECT()), '$.kickoffTransitions', CAST(? AS JSON)) WHERE id=?",
    [JSON.stringify([...(personal.kickoffTransitions ?? []).slice(-29), { from, to, ...details }]), profileId],
  );
}

export async function processLocalKickoffs(now = new Date()) {
  const { day, start, end } = kickoffWindow(now);
  const sqlTime = (time) => time.replace('T', ' ');
  const [[profiles], [listed]] = await Promise.all([
    pool.execute(`SELECT DISTINCT profile.id FROM profiles profile
      JOIN JSON_TABLE(COALESCE(profile.state_json, JSON_OBJECT()), '$.kickoffs[*]'
        COLUMNS (match_id VARCHAR(80) PATH '$.matchId')) AS plan
      LEFT JOIN matches m ON m.id=plan.match_id
      WHERE m.match_date IS NULL OR m.match_time IS NULL OR TIMESTAMP(m.match_date, m.match_time) <= ?`, [sqlTime(end)]),
    pool.execute(`SELECT m.id FROM matches m
      JOIN profiles p ON p.id='main'
      WHERE m.match_date=? AND (m.sport='football' OR m.sport IS NULL)
        AND m.match_time BETWEEN ? AND ?
        AND NOT (COALESCE(JSON_UNQUOTE(JSON_EXTRACT(p.state_json, '$.kickoffWatch.day')), '')=?
          AND JSON_CONTAINS(COALESCE(JSON_EXTRACT(p.state_json, '$.kickoffWatch.matches'), JSON_ARRAY()), JSON_QUOTE(m.id)))`,
    [day, start.slice(0, 10) === day ? start.slice(11) : '00:00:00', end.slice(11), day]),
  ]);
  const profileIds = new Set(profiles.map(({ id }) => id));
  if (listed.length) profileIds.add('main');
  for (const id of profileIds) {
    await transaction(true, async (connection) => {
      const personal = await kickoffProfile(connection, id);
      const existing = personal.kickoffs ?? [];
      const shared = await getState(connection);
      const state = kickoffProfileState(shared, personal, id);
      const automatic = id === 'main' && listed.length
        ? watchListedMatches(state, existing, listed.map(({ id }) => id), personal.kickoffWatch, now)
        : null;
      const { positions, pending, changes } = openScheduledKickoffs(state, [...existing, ...(automatic?.plans ?? [])], now);
      if (existing.length) await updateKickoffPlans(connection, id, pending);
      if (automatic) {
        await connection.execute(
          "UPDATE profiles SET state_json=JSON_SET(COALESCE(state_json,JSON_OBJECT()), '$.kickoffWatch', CAST(? AS JSON)) WHERE id=?",
          [JSON.stringify(automatic.watch), id],
        );
      }
      if (!positions.length) return;

      const openings = [...positions, ...state.activeBets];
      const byId = new Map(changes.map((match) => [match.id, match]));
      if (id === 'main' || byId.size) {
        const matches = state.matches.map((match) => byId.get(match.id) ?? match);
        const markets = byId.get(shared.selectedMatchId)?.markets ?? shared.markets;
        await saveState(connection, { ...shared, matches, markets, activeBets: id === 'main' ? openings : shared.activeBets });
      }
      if (id !== 'main') {
        await connection.execute(
          "UPDATE profiles SET state_json=JSON_SET(state_json, '$.activeBets', CAST(? AS JSON)) WHERE id=?",
          [JSON.stringify(openings), id],
        );
      }

      const nextShared = await getState(connection);
      const next = kickoffProfileState(nextShared, { ...personal, activeBets: openings }, id);
      const ids = new Set(positions.map((position) => position.id));
      const marketIds = new Set(positions.map((position) => position.marketId));
      const matchChanges = next.matches.filter((match) => byId.has(match.id));
      const catalog = next.marketCatalog.filter((market) => marketIds.has(market.id));
      await recordKickoffTransition(connection, personal, id, state, next, {
        positions: next.activeBets.filter((position) => ids.has(position.id)),
        matches: matchChanges, catalog,
      });

      if (matchChanges.length) {
        const [others] = await connection.execute('SELECT id, state_json FROM profiles WHERE id<>?', [id]);
        for (const { id: otherId, state_json: raw } of others) {
          const other = parseKickoffState(raw);
          if (otherId !== 'main' && !other.sharedCatalogs) continue;
          await recordKickoffTransition(connection, other, otherId,
            kickoffProfileState(shared, other, otherId), kickoffProfileState(nextShared, other, otherId),
            { positions: [], matches: matchChanges, catalog });
        }
      }
    });
  }
}

export function startLocalKickoffs() {
  let running = false;
  async function check() {
    if (running) return;
    running = true;
    try {
      await processLocalKickoffs();
    } catch (error) {
      console.error('Paris au coup d’envoi :', error.message);
    } finally {
      running = false;
    }
  }
  const timer = setInterval(check, 1000);
  timer.unref();
  void check();
  return () => clearInterval(timer);
}

export function createApiMiddleware({ localKickoffs = false } = {}) {
  return async (request, response, next) => {
    const pathname = (request.url ?? '/').split('?', 1)[0];
    if (!pathname.startsWith('/api/')) return next?.();
    if (!(await authorize(request, response, pathname))) return;
    try {
      if (pathname === '/api/fixtures/today') {
        const params = new URL(request.url, 'http://localhost').searchParams;
        if (params.get('view') === 'scores' && request.method === 'GET') {
          const date = params.get('date') ?? localDateKey();
          const parsed = new Date(`${date}T12:00:00Z`);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
            return sendJson(response, 400, { error: 'Date de score invalide.' });
          }
          return sendJson(response, 200, { scores: await footballScores(date) });
        }
        if (params.get('view') === 'competitions' && request.method === 'GET') {
          const competitions = await readFootballCompetitions();
          const [[row]] = await pool.execute('SELECT payload FROM daily_fixture_cache WHERE fixture_date=?', [localDateKey()]);
          const cached = typeof row?.payload === 'string' ? JSON.parse(row.payload) : row?.payload;
          const available = [...new Set((cached?.fixtures ?? []).map(({ competition }) => competition).filter(Boolean))];
          return sendJson(response, 200, { competitions, available });
        }
        if (params.get('view') === 'competitions' && request.method === 'PUT') {
          const { competitions } = await readBody(request);
          if (!Array.isArray(competitions) || competitions.length > 100
            || competitions.some((name) => typeof name !== 'string' || !name.trim() || name.trim().length > 120)) {
            return sendJson(response, 400, { error: 'Liste de compétitions invalide.' });
          }
          const unique = [...new Map(competitions.map((name) => [footballCompetitionKey(name), name.trim()])).values()];
          await transaction(true, (connection) => connection.execute(
            "UPDATE profiles SET state_json=JSON_SET(COALESCE(state_json,JSON_OBJECT()), '$.footballCompetitions', CAST(? AS JSON)) WHERE id='main'",
            [JSON.stringify(unique)],
          ));
          return sendJson(response, 200, { competitions: unique });
        }
        if (request.method !== 'GET') return sendJson(response, 405, { error: 'Méthode interdite.' });
        const sport = params.get('sport') ?? 'football';
        if (sport !== 'football' && sport !== 'basketball') {
          return sendJson(response, 400, { error: 'Sport indisponible dans le calendrier.' });
        }
        if (sport === 'basketball') return sendJson(response, 200, await dailyFixtures(sport));
        const [schedule, competitions] = await Promise.all([dailyFixtures(sport), readFootballCompetitions()]);
        const allowed = new Set(competitions.map(footballCompetitionKey));
        const fixtures = schedule.fixtures.filter(({ competition }) => allowed.has(footballCompetitionKey(competition)));
        return sendJson(response, 200, { ...schedule, fixtures });
      }
      if (pathname === '/api/kickoff' && localKickoffs) {
        const id = String(request.headers['x-odds-profile'] ?? 'main');
        if (request.method === 'GET') {
          const base = new URL(request.url, 'http://localhost').searchParams.get('revision');
          const payload = await transaction(false, async (connection) => {
            const personal = await kickoffProfile(connection, id);
            const transitions = personal.kickoffTransitions ?? [];
            if (base && transitions.some(({ from }) => from === base)) {
              const state = kickoffProfileState(await getState(connection), personal, id);
              const revision = kickoffRevision(state, id);
              const sync = kickoffTransitions(transitions, base, revision);
              if (sync.length) return { plans: personal.kickoffs ?? [], revision, sync };
            }
            return { plans: personal.kickoffs ?? [] };
          });
          return sendJson(response, 200, payload);
        }
        if (!['POST', 'DELETE'].includes(request.method)) return sendJson(response, 405, { error: 'Méthode interdite.' });
        const body = await readBody(request);
        const result = await transaction(true, async (connection) => {
          const { kickoffs: pending = [] } = await kickoffProfile(connection, id);
          const additions = request.method === 'POST'
            ? prepareKickoffs(await getState(connection), pending, body) : [];
          const plans = request.method === 'POST'
            ? [...pending, ...additions] : pending.filter((plan) => plan.id !== body.id);
          await updateKickoffPlans(connection, id, plans);
          return { plans, created: additions.length };
        });
        return sendJson(response, request.method === 'POST' ? 201 : 200, result);
      }
      if (request.method === 'GET' && pathname === '/api/statistics/markets') {
        const params = new URL(request.url, 'http://localhost').searchParams;
        const profileFilter = params.get('profile') ?? 'all';
        const sportFilter = params.get('sport') ?? 'all';
        const statistics = await transaction(false, async (connection) => {
          const shared = await getState(connection);
          const [profileRows] = await connection.query("SELECT id,state_json FROM profiles WHERE id<>'main'");
          const catalogNames = new Map(shared.marketCatalog.map(({ id, name }) => [id, name]));
          const matchSports = new Map(shared.matches.map(({ id, sport }) => [id, sport || 'unknown']));
          const groups = new Map();
          const addPositions = (activeBets = [], closedBets = [], profileId) => {
            if (profileFilter !== 'all' && profileFilter !== profileId) return;
            for (const [position, closed] of [
              ...activeBets.map((bet) => [bet, false]),
              ...closedBets.map((bet) => [bet, true]),
            ]) {
              const sport = matchSports.get(position.matchId) ?? 'unknown';
              if (sportFilter !== 'all' && sportFilter !== sport) continue;
              const marketId = position.marketId ?? 'unknown';
              const key = marketId === 'unknown' ? (position.marketName ?? 'unknown') : marketId;
              const market = groups.get(key) ?? {
                key,
                name: catalogNames.get(marketId) ?? position.marketName ?? 'Marché inconnu',
                oddsTotal: 0,
                stakeTotal: 0,
                count: 0,
                layLiabilityTotal: 0,
                layCount: 0,
                wins: 0,
                resolvedCount: 0,
              };
              const odds = Number(position.entryOdds) || 0;
              const stake = Number(position.stake) || 0;
              market.oddsTotal += odds;
              market.stakeTotal += stake;
              market.count += 1;
              if (position.type === 'LAY') {
                market.layLiabilityTotal += stake * Math.max(0, odds - 1);
                market.layCount += 1;
              }
              if (closed) {
                const recordedPnL = Number(position.finalPnL);
                const pnl = position.finalPnL != null && Number.isFinite(recordedPnL)
                  ? recordedPnL
                  : calculatePnL(position.type, odds, position.exitOdds == null ? null : Number(position.exitOdds), stake);
                if (Number.isFinite(pnl)) {
                  market.resolvedCount += 1;
                  if (pnl > 0) market.wins += 1;
                }
              }
              groups.set(key, market);
            }
          };
          addPositions(shared.activeBets, shared.closedBets, 'main');
          for (const { id, state_json: rawState } of profileRows) {
            const state = typeof rawState === 'string' ? JSON.parse(rawState) : rawState;
            addPositions(state?.activeBets, state?.closedBets, id);
          }
          return {
            profileCount: profileRows.length + 1,
            markets: [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'fr')),
          };
        });
        return sendJson(response, 200, statistics);
      }
      if (await handleProfiles(request, response, pathname, pool, { getState, saveState })) return;
      if (request.method === 'GET' && pathname === '/api/state') {
        const state = await transaction(false, getState);
        return sendJson(response, 200, { ...state, revision: stateRevision(state) });
      }
      if (request.method === 'POST' && pathname === '/api/teams') {
        const { name: input } = await readBody(request);
        const name = typeof input === 'string' ? input.trim() : '';
        if (!name || name.length > 60) return sendJson(response, 400, { error: 'Nom de participant invalide.' });
        const participant = await transaction(true, async (connection) => {
          const [teams] = await connection.query('SELECT name FROM teams');
          const key = participantNameKey(name);
          if (teams.some((team) => participantNameKey(team.name) === key)) return null;
          const id = `team-${randomUUID()}`;
          await connection.execute('INSERT INTO teams (id,name,created_at) VALUES (?,?,UTC_TIMESTAMP())', [id, name]);
          return { id, name };
        });
        return participant ? sendJson(response, 201, participant)
          : sendJson(response, 409, { error: 'Ce participant existe déjà.' });
      }
      if (request.method === 'PUT' && pathname === '/api/state') {
        const state = await readBody(request);
        const revision = await transaction(true, async (connection) => {
          const currentState = await getState(connection);
          if (state?.revision !== stateRevision(currentState)) return null;
          await saveState(connection, state);
          return stateRevision(await getState(connection));
        });
        return revision
          ? sendJson(response, 200, { saved: true, revision })
          : sendJson(response, 409, { error: 'Les données ont changé sur un autre écran. Rechargez la page avant de modifier les données.' });
      }
      if (request.method === 'DELETE' && pathname === '/api/positions/closed') {
        await transaction(true, (connection) => connection.query('DELETE FROM positions WHERE closed_at_label IS NOT NULL'));
        return sendJson(response, 200, { cleared: true });
      }
      return sendJson(response, 404, { error: 'Route API inconnue' });
    } catch (error) {
      if (error.code) {
        console.error('MySQL:', error.code, error.message);
        if (error.code === 'ER_NO_SUCH_TABLE' && /profiles/.test(error.message)) {
          return sendJson(response, 503, { error: 'Appliquez la migration 006-profiles à la base utilisée par ce serveur.' });
        }
        if (error.code === 'ER_NO_SUCH_TABLE' && /daily_fixture_cache/.test(error.message)) {
          return sendJson(response, 503, { error: 'Appliquez la migration 007-daily-fixtures à la base utilisée par ce serveur.' });
        }
        if (error.code === 'ER_ACCESS_DENIED_ERROR') {
          return sendJson(response, 503, { error: 'Accès MySQL refusé. Vérifiez MYSQL_USER et MYSQL_PASSWORD dans .env.' });
        }
        if (error.code === 'ER_BAD_FIELD_ERROR' && /Unknown column 'sport'/.test(error.message)) {
          return sendJson(response, 503, { error: 'Vérifiez les migrations 004-match-sport et 008-market-sport de la base utilisée par ce serveur.' });
        }
        if (error.code === 'ER_BAD_FIELD_ERROR' && /Unknown column 'tag'/.test(error.message)) {
          return sendJson(response, 503, { error: 'La colonne tag manque dans positions. Appliquez la migration 003-position-tag à la base utilisée par ce serveur.' });
        }
        if (error.code === 'ER_BAD_DB_ERROR' || error.code === 'ER_NO_SUCH_TABLE') {
          return sendJson(response, 503, { error: 'Base OddsBoost introuvable ou incomplète. Vérifiez MYSQL_DATABASE et l’import.' });
        }
        return sendJson(response, 503, { error: 'Opération MySQL impossible. Consultez le journal du serveur.' });
      }
      return sendJson(response, 400, { error: error.message || 'Erreur de base de données' });
    }
  };
}

export function closeDatabase() { return pool.end(); }
