import React, { useState } from 'react';
import { ArrowLeft, BarChart3, History, Pencil, Trophy } from 'lucide-react';
import { MATCH_SPORTS, calculatePnL, closureDateTime, formatExitOdds, formatMatchDate, getPositionAmounts, localDateKey, matchesHistoryPeriod, maxPositionProfit, positionDurationLabel } from '../utils/betting.js';
import { teamsForBet, teamsForBets } from '../utils/betTeams.js';
import { presetMarketSport } from '../utils/marketSports.js';
import SportFilter from './SportFilter.jsx';
import PositionEditor from './PositionEditor.jsx';

const signedEuros = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  signDisplay: 'exceptZero',
});

const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

function MarketResultsChart({ bets, resultFor }) {
  const markets = new Map();
  for (const bet of bets) {
    const name = bet.marketName ?? 'Over 1.5 goals';
    const market = markets.get(name) ?? { name, total: 0, count: 0 };
    market.total += Math.round(resultFor(bet) * 100);
    market.count++;
    markets.set(name, market);
  }
  const ranked = [...markets.values()].sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'fr'));
  const scale = ranked.reduce((max, { total }) => Math.max(max, Math.abs(total)), 1);

  return <figure className="rounded-xl border border-slate-800 bg-slate-950 p-4">
    <figcaption className="mb-4 text-sm font-semibold text-slate-200">Résultat net par marché</figcaption>
    <ol className="space-y-4">
      {ranked.map(({ name, total, count }) => {
        const width = Math.abs(total) / scale * 50;
        return <li key={name}>
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-sm">
            <span className="min-w-0 break-words text-slate-200">{name} <span className="text-xs text-slate-400">· {count} {count === 1 ? 'position' : 'positions'}</span></span>
            <strong className={`tabular-nums ${total > 0 ? 'text-emerald-300' : total < 0 ? 'text-rose-300' : 'text-slate-300'}`}>{signedEuros.format(total / 100)}</strong>
          </div>
          <div aria-hidden="true" className="relative h-3 rounded bg-slate-900">
            <span className="absolute inset-y-0 left-1/2 z-10 w-px bg-slate-500" />
            <span className={`absolute inset-y-0 rounded-sm ${total < 0 ? 'bg-rose-500' : 'bg-emerald-500'}`}
              style={{ left: `${total < 0 ? 50 - width : 50}%`, width: `${width}%` }} />
          </div>
        </li>;
      })}
    </ol>
    <div aria-hidden="true" className="mt-2 grid grid-cols-3 text-xs text-slate-400">
      <span>Pertes</span><span className="text-center">0 €</span><span className="text-right">Gains</span>
    </div>
  </figure>;
}

function PositionRecords({ bets, resultFor, onSelect, sportFilter }) {
  const records = bets
    .map((bet) => ({ bet, result: Number(resultFor(bet).toFixed(2)) }))
    .filter(({ result }) => Number.isFinite(result) && result > 0)
    .sort((a, b) => b.result - a.result)
    .slice(0, 3);

  return (
    <section aria-labelledby="position-records-title" className="mb-4 rounded-xl border border-slate-800 bg-slate-950 p-4">
      <h3 id="position-records-title" className="flex items-center gap-2 text-sm font-semibold text-slate-200">
        <Trophy aria-hidden="true" className="h-4 w-4 text-amber-400" /> Record
      </h3>
      <p className="mt-1 text-xs text-slate-400">{sportFilter === 'all'
        ? 'Meilleurs gains nets de tout l’historique'
        : `Meilleurs gains nets · ${MATCH_SPORTS[sportFilter] ?? 'Sport non renseigné'} · Toutes les dates`}</p>
      {records.length ? (
        <ol className="mt-3 grid gap-2 sm:grid-cols-3">
          {records.map(({ bet, result }, index) => (
            <li key={bet.id} className="min-w-0">
              <button type="button" onClick={() => onSelect(bet.id)}
                className="flex h-full w-full items-start gap-3 rounded-lg border border-slate-800 bg-slate-900 p-3 text-left hover:border-emerald-500/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400">
                <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-400/10 text-xs font-semibold text-amber-300">
                  {index + 1}
                </span>
                <span className="min-w-0">
                  <strong className="block text-base font-semibold tabular-nums text-emerald-300">{signedEuros.format(result)}</strong>
                  <span className="mt-1 block break-words text-sm text-slate-200">{bet.matchName || 'Match non renseigné'}</span>
                  <span className="mt-0.5 block break-words text-xs text-slate-400">
                    {bet.marketName || 'Marché non renseigné'} · {bet.type === 'LAY' ? 'Contre' : 'Pour'} · {bet.tag ?? 'prod'}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      ) : <p className="mt-3 text-sm text-slate-400">Aucune position gagnante pour le moment.</p>}
    </section>
  );
}

function closedAtLabel(bet) {
  const date = closureDateTime(bet.closedAt);
  return date ? date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'medium' }) : bet.closedAt;
}

function PositionDetails({ bet, result, onClose, onComment }) {
  const [comment, setComment] = useState(bet.comment ?? '');
  const [commentError, setCommentError] = useState('');
  const { liability, matchedStake } = getPositionAmounts(bet.type, bet.entryOdds, bet.stake);
  const fields = [
    ['Marché', bet.marketName || 'Non renseigné'],
    ['Type de position', bet.type === 'LAY' ? 'Contre (Lay)' : 'Pour (Back)'],
    ['Date du match', formatMatchDate(bet.matchDate, bet.matchTime) || 'Non renseignée'],
    ['Ouverture', bet.timestamp || 'Non renseignée'],
    ['Cote d’entrée', bet.entryOdds.toFixed(2)],
    ['Cote de sortie', formatExitOdds(bet.exitOdds)],
    [bet.type === 'LAY' ? 'Mise Lay' : 'Mise Back', euros.format(matchedStake)],
    ...(bet.type === 'LAY' ? [['Liability', euros.format(liability)]] : []),
    ['Coupure', closedAtLabel(bet) || 'Non renseignée'],
    ['Survie de position', positionDurationLabel(bet)],
    ['Gain net maximal', euros.format(maxPositionProfit(bet.type, bet.entryOdds, bet.stake))],
  ];
  return (
    <dialog
      ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal(); }}
      onClose={onClose}
      onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}
      aria-labelledby="position-details-title"
      className="m-0 h-[100dvh] max-h-none w-screen max-w-none overflow-y-auto bg-slate-950 p-0 text-slate-100"
    >
      <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-8">
        <form method="dialog">
          <button type="submit" className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm hover:bg-slate-800">
            <ArrowLeft className="h-4 w-4" /> Retour à l’historique
          </button>
        </form>
        <header className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <h2 id="position-details-title" className="text-sm font-medium text-slate-400">Détail de la position fermée</h2>
          <p className="mt-1 break-words text-2xl font-bold">{bet.matchName || 'Match non renseigné'}</p>
          <p className="mt-4 text-sm text-slate-400">Résultat net</p>
          <p className={`text-3xl font-bold tabular-nums ${result > 0 ? 'text-emerald-400' : result < 0 ? 'text-rose-400' : 'text-slate-100'}`}>
            {signedEuros.format(result)}
          </p>
        </header>
        <dl className="grid gap-3 sm:grid-cols-2">
          {fields.map(([label, value]) => (
            <div key={label} className="rounded-xl border border-slate-800 bg-slate-900 p-4">
              <dt className="text-xs font-medium text-slate-400">{label}</dt>
              <dd className="mt-1 break-words text-base font-semibold text-slate-100">{value}</dd>
            </div>
          ))}
        </dl>
        <form className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-4" onSubmit={(event) => {
          event.preventDefault();
          setCommentError(onComment(bet.id, comment));
        }}>
          <label className="block text-sm font-medium" htmlFor="position-comment">Commentaire</label>
          <textarea id="position-comment" rows={4} maxLength={4000} value={comment}
            onChange={(event) => setComment(event.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm" />
          {commentError && <p role="alert" className="text-sm text-rose-300">{commentError}</p>}
          <button type="submit" disabled={comment === (bet.comment ?? '')}
            className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-40">
            Enregistrer le commentaire
          </button>
        </form>
      </div>
    </dialog>
  );
}

function historySportFilter(bets, matches, marketCatalog) {
  const matchSports = new Map(matches.map(({ id, sport }) => [id, sport]));
  const catalogSports = new Map(marketCatalog.map(({ id, sport }) => [id, sport]));
  const labelKey = (name) => name?.trim().toLocaleLowerCase('fr');
  const idsByLabel = new Map();
  for (const { id, name } of marketCatalog) {
    const key = labelKey(name);
    if (!idsByLabel.has(key)) idsByLabel.set(key, []);
    idsByLabel.get(key).push(id);
  }

  // Older matches can share the same quote list across sports.
  // Infer unclassified markets from actual closed positions.
  const recordedSports = new Map();
  for (const { matchId, marketId } of bets) {
    const sport = matchSports.get(matchId);
    if (!marketId || !sport) continue;
    if (!recordedSports.has(marketId)) recordedSports.set(marketId, new Set());
    recordedSports.get(marketId).add(sport);
  }
  function marketSport(id) {
    const recorded = recordedSports.get(id);
    return presetMarketSport(id) ?? catalogSports.get(id)
      ?? (recorded?.size === 1 ? recorded.values().next().value : undefined);
  }

  return (bet, filter) => {
    const matchSport = matchSports.get(bet.matchId);
    if (filter === 'unknown') return !matchSport;
    if (marketSport(bet.marketId) !== filter || (matchSport && matchSport !== filter)) return false;

    // A snapshot can carry the label of a different catalogue market.
    const labelledIds = idsByLabel.get(labelKey(bet.marketName));
    return !labelledIds || labelledIds.some((id) => id === bet.marketId || marketSport(id) === filter);
  };
}

export default function BetHistory({ bets, matches = [], marketCatalog = [], onClear, onEdit, onDelete, onReopen, onComment }) {
  const [tagFilter, setTagFilter] = useState('all');
  const [sportFilter, setSportFilter] = useState('all');
  const [historyFilter, setHistoryFilter] = useState('all');
  const [resultFilter, setResultFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [marketFilter, setMarketFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('matches-today');
  const [specificDate, setSpecificDate] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortOrder, setSortOrder] = useState('recent');
  const [showMarketChart, setShowMarketChart] = useState(false);
  const [editingBet, setEditingBet] = useState(null);
  const [detailsId, setDetailsId] = useState(null);
  const detailsBet = detailsId ? bets.find((bet) => bet.id === detailsId) : null;
  const teams = teamsForBets(bets, matches);
  const matchesSport = historySportFilter(bets, matches, marketCatalog);
  const betsForSport = (filter) => filter === 'all' ? bets : bets.filter((bet) => matchesSport(bet, filter));
  const marketNames = (sportBets, filter) => [...new Set([
    ...sportBets.map((bet) => bet.marketName),
    ...matches.filter(({ sport }) => filter === 'all' || (filter === 'unknown' && !sport))
      .flatMap((match) => (match.markets ?? []).map((market) => market.name)),
  ].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const sportBets = betsForSport(sportFilter);
  const markets = marketNames(sportBets, sportFilter);
  const selectedMarket = markets.includes(marketFilter) ? marketFilter : 'all';

  function changeSport(filter) {
    setSportFilter(filter);
    if (marketFilter !== 'all' && !marketNames(betsForSport(filter), filter).includes(marketFilter)) {
      setMarketFilter('all');
    }
  }

  const resultFor = (bet) => {
    if (Number.isFinite(bet.finalPnL)) return bet.finalPnL;
    return calculatePnL(bet.type, Number(bet.entryOdds), bet.exitOdds, Number(bet.stake));
  };
  const today = new Date();
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const singleDate = { today: localDateKey(today), yesterday: localDateKey(yesterday), exact: specificDate }[dateFilter];
  const from = dateFilter === 'range' ? startDate : singleDate;
  const to = dateFilter === 'range' ? endDate : singleDate;
  const invalidRange = Boolean(from && to && from > to);
  const matchDates = new Map(matches.map((match) => [match.id, match.matchDate]));
  const filteredBets = sportBets.filter((bet) => {
    if (tagFilter !== 'all' && (bet.tag ?? 'prod') !== tagFilter) return false;
    if (dateFilter === 'matches-today'
      && (matchDates.get(bet.matchId) || bet.matchDate) !== localDateKey(today)) return false;
    if (!matchesHistoryPeriod(bet, from, to)) return false;
    const matchesTeamOrMatch = historyFilter === 'all'
      || (historyFilter.startsWith('team:') && teamsForBet(bet, matches).includes(historyFilter.slice(5)))
      || (historyFilter.startsWith('match:') && bet.matchId === historyFilter.slice(6));
    const result = resultFor(bet);
    const matchesResult = resultFilter === 'all'
      || (resultFilter === 'lost' && result < 0)
      || (resultFilter === 'won' && result >= 0);
    const matchesType = typeFilter === 'all' || bet.type === typeFilter;
    const matchesMarket = selectedMarket === 'all' || bet.marketName === selectedMarket;
    return matchesTeamOrMatch && matchesResult && matchesType && matchesMarket;
  });
  const totalPnL = Number(filteredBets.reduce((total, bet) => total + resultFor(bet), 0).toFixed(2));
  const visibleBets = [...filteredBets];
  if (sortOrder === 'oldest') visibleBets.reverse();
  if (sortOrder === 'lowest-pnl') visibleBets.sort((a, b) => resultFor(a) - resultFor(b));
  if (sortOrder === 'highest-pnl') visibleBets.sort((a, b) => resultFor(b) - resultFor(a));
  return <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
    <PositionRecords bets={sportBets} resultFor={resultFor} onSelect={setDetailsId} sportFilter={sportFilter} />
    <div className="flex flex-wrap items-center justify-between gap-2 mb-4"><h3 className="text-base font-semibold text-slate-200 flex items-center gap-2"><History className="w-5 h-5 text-emerald-400" />Historique des Positions Fermées</h3><div className="flex flex-wrap items-center gap-2"><SportFilter value={sportFilter} onChange={changeSport} />
      <select aria-label="Filtrer par tag" value={tagFilter} onChange={(event) => setTagFilter(event.target.value)}
        className="rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 text-[10px] text-slate-300">
        <option value="all">Tous les tags</option>
        <option value="prod">prod</option>
        <option value="dry-run">dry-run</option>
      </select>
      <select aria-label="Filtrer par résultat" value={resultFilter} onChange={(event) => setResultFilter(event.target.value)} className="rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 text-[10px] text-slate-300"><option value="all">Tous les résultats</option><option value="lost">Perdus</option><option value="won">Gagnés</option></select><select aria-label="Filtrer par type de pari" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} className="rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 text-[10px] text-slate-300"><option value="all">Tous les types</option><option value="BACK">Back · Pour</option><option value="LAY">Lay · Contre</option></select><select aria-label="Filtrer par marché" value={selectedMarket} onChange={(event) => setMarketFilter(event.target.value)} className="max-w-48 rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 text-[10px] text-slate-300"><option value="all">Tous les marchés</option>{markets.map((market) => <option key={market} value={market}>{market}</option>)}</select><select aria-label="Filtrer l’historique par équipe ou match" value={historyFilter} onChange={(event) => setHistoryFilter(event.target.value)} className="max-w-48 rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 text-[10px] text-slate-300"><option value="all">Toutes les équipes et matchs</option><optgroup label="Équipes">{teams.map((team) => <option key={`team:${team}`} value={`team:${team}`}>{team}</option>)}</optgroup><optgroup label="Matchs">{matches.map((match) => <option key={`match:${match.id}`} value={`match:${match.id}`}>{match.homeTeam} vs {match.awayTeam}{match.matchDate ? ` · ${match.matchDate}` : ''}</option>)}</optgroup></select>{bets.length > 0 && <button onClick={onClear} className="text-xs text-slate-500 hover:text-rose-400 transition">Effacer Historique</button>}</div></div>
    <div className="mb-4 flex flex-wrap items-end gap-3">
      <button type="button" aria-pressed={showMarketChart} onClick={() => setShowMarketChart((shown) => !shown)}
        className="inline-flex items-center gap-2 rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800 aria-pressed:border-indigo-500">
        <BarChart3 aria-hidden="true" className="h-4 w-4" />
        {showMarketChart ? 'Afficher la liste' : 'Graphique des marchés'}
      </button>
      <label className="text-xs text-slate-400">
        Période
        <select value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} className="mt-1 block rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-200">
          <option value="matches-today">Matchs du jour</option>
          <option value="all">Toutes les dates</option>
          <option value="today">Coupures d’aujourd’hui</option>
          <option value="yesterday">Coupures d’hier</option>
          <option value="exact">Date de coupure précise</option>
          <option value="range">Intervalle de coupure</option>
        </select>
      </label>
      {dateFilter === 'exact' && (
        <label className="text-xs text-slate-400">
          Jour
          <input type="date" value={specificDate} onChange={(event) => setSpecificDate(event.target.value)} className="mt-1 block rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-200" />
        </label>
      )}
      {dateFilter === 'range' && (
        <>
          <label className="text-xs text-slate-400">
            Du
            <input type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} className="mt-1 block rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-200" />
          </label>
          <label className="text-xs text-slate-400">
            Au
            <input type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} className="mt-1 block rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-200" />
          </label>
        </>
      )}
    </div>
    {invalidRange && <p role="alert" className="mb-3 text-xs text-rose-300">La date de fin doit être égale ou postérieure à la date de début.</p>}
    {(from || to) && bets.some((bet) => !closureDateTime(bet.closedAt)) && (
      <p className="mb-3 text-xs text-slate-400">Pour les anciennes coupures, le filtre utilise la date du match si elle est connue.</p>
    )}
    {!showMarketChart && (
      <label className="mb-3 flex flex-wrap items-center gap-2 text-sm font-medium text-slate-300">
        Trier les positions
        <select value={sortOrder} onChange={(event) => setSortOrder(event.target.value)}
          className="max-w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100">
          <option value="recent">Plus récents</option>
          <option value="oldest">Plus anciens</option>
          <option value="lowest-pnl">Gain net · du plus petit au plus grand</option>
          <option value="highest-pnl">Gain net · du plus grand au plus petit</option>
        </select>
      </label>
    )}
    <div role="status" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm">
      <span className="text-slate-300">
        {visibleBets.length} {visibleBets.length > 1 ? 'positions trouvées' : 'position trouvée'}
      </span>
      <span className="text-slate-300">
        Résultat net total{' '}
        <strong className={totalPnL > 0 ? 'text-emerald-400' : totalPnL < 0 ? 'text-rose-400' : 'text-slate-200'}>
          {signedEuros.format(totalPnL)}
        </strong>
      </span>
    </div>
    {visibleBets.length === 0 && <div className="text-center py-6 border border-dashed border-slate-800 rounded-xl text-slate-500 text-xs">{bets.length ? 'Aucune position pour ce filtre.' : 'Aucune position fermée pour le moment.'}</div>}
    {showMarketChart && filteredBets.length > 0 && <MarketResultsChart bets={filteredBets} resultFor={resultFor} />}
    {!showMarketChart && <div className="space-y-2.5 pr-1">{visibleBets.map((bet) => { const amounts = getPositionAmounts(bet.type, bet.entryOdds, bet.stake); const result = resultFor(bet); return <article key={bet.id} className="relative flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/60 bg-slate-950 p-3 hover:border-slate-600">
      <button
        type="button"
        aria-label={`Voir les détails de la position · ${bet.matchName || 'Match'} · ${bet.marketName || 'Marché'}`}
        onClick={() => setDetailsId(bet.id)}
        className="absolute inset-0 cursor-pointer rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-400"
      />
      <div className="min-w-0 space-y-1"><div className="text-[10px] text-slate-300">{bet.marketName ?? 'Over 1.5 goals'} <span className="ml-1 rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-400">{bet.tag ?? 'prod'}</span></div><div className="text-[10px] text-slate-500">{bet.matchName || 'Match'}{bet.matchDate ? ` · ${formatMatchDate(bet.matchDate, bet.matchTime)}` : ''}</div><div className="flex items-center gap-2"><span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${bet.type === 'BACK' ? 'bg-blue-500/20 text-blue-400' : 'bg-rose-500/20 text-rose-400'}`}>{bet.type === 'BACK' ? 'POUR' : 'CONTRE'}</span><span className="text-xs text-slate-300 font-mono">{bet.entryOdds.toFixed(2)} → {formatExitOdds(bet.exitOdds)}</span><span className="text-[10px] text-slate-500 font-mono">({closedAtLabel(bet)})</span></div><div className="text-[11px] text-slate-500">{bet.type === 'LAY' ? `Liability: ${amounts.liability.toFixed(2)} € · Mise Lay: ${amounts.matchedStake.toFixed(2)} €` : `Mise Back: ${Number(bet.stake).toFixed(2)} €`}</div></div><div className="pointer-events-none relative z-10 flex flex-wrap items-center gap-2"><div className="text-right"><div className={`font-mono text-sm font-bold ${result >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{result >= 0 ? '+' : ''}{result.toFixed(2)} €</div><span className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold">{result < 0 ? 'Perdu' : 'Gagné'} &amp; Sauvegardé</span></div><button type="button" title="Modifier ou supprimer" onClick={() => setEditingBet(bet)} className="pointer-events-auto rounded-lg border border-slate-700 p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100"><Pencil className="h-4 w-4" /></button></div>
    </article>; })}</div>}
    {detailsBet && <PositionDetails key={detailsBet.id} bet={detailsBet} result={resultFor(detailsBet)} onComment={onComment} onClose={() => setDetailsId(null)} />}
    {editingBet && <PositionEditor bet={editingBet} matches={matches} marketCatalog={marketCatalog} closed onReopen={() => { onReopen(editingBet); setEditingBet(null); }} onClose={() => setEditingBet(null)} onSave={(changes) => { onEdit(editingBet, changes); setEditingBet(null); }} onDelete={(bet) => { onDelete(bet); setEditingBet(null); }} />}
  </section>;
}
