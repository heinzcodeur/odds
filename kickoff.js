import { randomUUID } from 'node:crypto';
import { matchAvailableForCombinedBets, maxPositionProfit } from './src/utils/betting.js';
import { footballMarketOptions, marketPresetsForSport, standardKickoffMarketIds } from './src/utils/marketSports.js';

const parisClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});
export const parisTime = (date) => parisClock.format(date).replace(' ', 'T');

export function parseKickoffState(raw) {
  return (typeof raw === 'string' ? JSON.parse(raw) : raw) ?? {};
}

export function prepareKickoffs(state, pending, { matchIds, marketIds, type, odds, stake }, now = new Date()) {
  if (!Array.isArray(matchIds) || !Array.isArray(marketIds) || !matchIds.length || !marketIds.length) {
    throw new Error('Choisissez au moins un match et un marché.');
  }
  if (!['BACK', 'LAY'].includes(type) || !Number.isFinite(odds) || odds < 1.01
    || !Number.isFinite(stake) || stake < 0.01 || !Number.isFinite(maxPositionProfit(type, odds, stake) * 40)) {
    throw new Error('Vérifiez le type de position, la cote et la mise.');
  }
  const matches = [...new Set(matchIds)].map((id) => state.matches.find((match) => match.id === id));
  const options = footballMarketOptions(state.marketCatalog, state.matches);
  const markets = [...new Set(marketIds)].map((id) => options.find((market) => market.id === id));
  if (markets.some((market) => !market)) throw new Error('Marché de football indisponible.');
  if (matches.some((match) => !match || (match.sport && match.sport !== 'football')
    || match.matchDate !== parisTime(now).slice(0, 10) || !matchAvailableForCombinedBets(match, now))) {
    throw new Error('Choisissez des matchs de football du jour qui n’ont pas encore commencé.');
  }
  if (matches.some((match) => (match.markets?.length ?? 0)
    + markets.filter((market) => !match.markets?.some(({ id }) => id === market.id)).length > 30)) {
    throw new Error('Un match sélectionné a atteint la limite de 30 marchés.');
  }

  return matches.flatMap((match) => markets
    .filter(({ id }) => !pending.some((plan) => plan.matchId === match.id && plan.marketId === id && plan.type === type))
    .map(({ id, name }) => ({
      id: 'kickoff-' + randomUUID(), matchId: match.id, marketId: id, marketName: name, type, odds, stake,
      matchName: `${match.homeTeam} vs ${match.awayTeam}`, matchDate: match.matchDate, matchTime: match.matchTime,
    })));
}

export function kickoffWindow(now) {
  const end = parisTime(now);
  return { day: end.slice(0, 10), end, start: parisTime(new Date(now.getTime() - 5 * 60_000)) };
}

function kickoffTime(match) {
  if (!match?.matchDate || !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(match.matchTime)
    || (match.sport && match.sport !== 'football')) return '';
  const time = match.matchTime.length === 5 ? match.matchTime + ':00' : match.matchTime;
  return match.matchDate + 'T' + time;
}

function positionKey({ matchId, marketId, type }) {
  return JSON.stringify([matchId, marketId, type]);
}

const automaticMarkets = marketPresetsForSport('football').filter(({ id }) => standardKickoffMarketIds.includes(id));

export function watchListedMatches(state, pending, candidateIds, watch, now) {
  const { day, start, end } = kickoffWindow(now);
  const handled = new Set(watch?.day === day ? watch.matches : []);
  const candidates = new Set(candidateIds);
  const alreadyCovered = new Set([...pending, ...[...state.activeBets, ...state.closedBets].filter((position) =>
    position.tag === 'dry-run' && position.id.startsWith('kickoff-') && position.matchDate === day)].map(positionKey));
  const plans = [];
  for (const match of state.matches) {
    if (!candidates.has(match.id) || handled.has(match.id) || match.matchDate !== day) continue;
    const time = kickoffTime(match);
    if (!time || time < start || time > end) continue;
    handled.add(match.id);
    for (const market of automaticMarkets) {
      const bet = { matchId: match.id, marketId: market.id, type: 'BACK' };
      if (alreadyCovered.has(positionKey(bet))) continue;
      const quote = match.markets?.find(({ id }) => id === market.id)
        ?? (market.id === 'over-1-5' ? match.markets?.find(({ id, name }) => id === 'default' && name === market.name) : null);
      const odds = Number.isFinite(quote?.backOdds) && quote.backOdds >= 1.01 ? quote.backOdds : 1.5;
      plans.push({
        ...bet, id: `kickoff-watch-${day}-${match.id}-${market.id}`, marketName: market.name, odds, stake: 1,
      });
    }
  }
  return { plans, watch: { day, matches: [...handled] } };
}

export function openScheduledKickoffs(state, plans, now = new Date()) {
  const { end: localNow, start: cutoff } = kickoffWindow(now);
  const matches = new Map(state.matches.map((match) => [match.id, match]));
  const known = new Set([...state.activeBets, ...state.closedBets].map(({ id }) => id));
  const touched = new Set();
  const remaining = [];
  const positions = [];

  for (const plan of plans) {
    const match = matches.get(plan.matchId);
    const kickoff = kickoffTime(match);
    if (!kickoff || known.has(plan.id) || kickoff < cutoff) continue;
    if (kickoff > localNow) {
      remaining.push({ ...plan, matchDate: match.matchDate, matchTime: match.matchTime });
      continue;
    }
    const markets = match.markets ?? [];
    const existing = markets.find(({ id }) => id === plan.marketId);
    if (!existing) {
      if (markets.length >= 30) continue;
      matches.set(match.id, { ...match, markets: [...markets, {
        id: plan.marketId, name: plan.marketName, backOdds: plan.odds, layOdds: plan.odds,
      }] });
      touched.add(match.id);
    }
    known.add(plan.id);
    positions.push({
      id: plan.id, type: plan.type, tag: 'dry-run', entryOdds: plan.odds, stake: plan.stake,
      targetProfit: Math.ceil(maxPositionProfit(plan.type, plan.odds, plan.stake) * 40) / 100 || null,
      marketId: plan.marketId, categoryId: plan.marketId, marketName: existing?.name ?? plan.marketName,
      matchId: match.id, matchName: `${match.homeTeam} vs ${match.awayTeam}`,
      matchDate: match.matchDate, matchTime: match.matchTime,
      timestamp: now.toISOString(), openedAt: now.toISOString(),
    });
  }
  return { pending: remaining, positions, changes: [...touched].map((id) => matches.get(id)) };
}

export function kickoffTransitions(transitions, base, current) {
  const path = [];
  for (const transition of transitions) {
    if (transition.from !== base) continue;
    path.push(transition);
    base = transition.to;
    if (base === current) return path;
  }
  return [];
}
