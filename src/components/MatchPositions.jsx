import React from 'react';
import { MATCH_SPORTS, closedPositionPnL, formatMatchDate } from '../utils/betting.js';

const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const signedEuros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', signDisplay: 'exceptZero' });

function PositionList({ title, bets, resultLabel, resultFor, empty }) {
  return (
    <section className="space-y-3">
      <h3 className="text-base font-semibold text-slate-100">{title} ({bets.length})</h3>
      {bets.length ? (
        <ul className="space-y-2">
          {bets.map((bet) => {
            const result = resultFor(bet);
            const resultColor = result > 0 ? 'text-emerald-300' : result < 0 ? 'text-rose-300' : 'text-slate-200';
            return (
              <li key={bet.id} className="grid gap-3 rounded-xl border border-slate-800 bg-slate-900 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0">
                  <p className="break-words font-medium text-slate-100">{bet.marketName || 'Marché non renseigné'}</p>
                  <p className="mt-1 text-xs text-slate-400">{bet.type === 'LAY' ? 'Lay · Contre' : 'Back · Pour'} · {bet.tag ?? 'prod'}</p>
                </div>
                <dl className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 sm:gap-6">
                  <div>
                    <dt className="text-slate-400">Cote d’entrée</dt>
                    <dd className="mt-1 font-mono text-sm text-slate-100">{Number(bet.entryOdds).toFixed(2)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">{bet.type === 'LAY' ? 'Mise Lay' : 'Mise'}</dt>
                    <dd className="mt-1 font-mono text-sm text-slate-100">{euros.format(bet.stake)}</dd>
                  </div>
                  <div>
                    <dt className="text-slate-400">{resultLabel}</dt>
                    <dd className={`mt-1 font-mono text-sm font-semibold ${resultColor}`}>
                      {Number.isFinite(result) ? signedEuros.format(result) : '—'}
                    </dd>
                  </div>
                </dl>
              </li>
            );
          })}
        </ul>
      ) : <p className="text-sm text-slate-400">{empty}</p>}
    </section>
  );
}

export default function MatchPositions({ match, activeBets, closedBets, pnlFor, onClose }) {
  const matchDate = formatMatchDate(match.matchDate, match.matchTime);
  const matchContext = [matchDate, MATCH_SPORTS[match.sport]].filter(Boolean).join(' · ');
  const forMatch = (bet) => (bet.matchId ?? 'legacy-match') === match.id;
  const active = activeBets.filter(forMatch);
  const closed = closedBets.filter(forMatch);

  return (
    <dialog
      ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal(); }}
      onClose={onClose}
      aria-labelledby="back-office-match-positions-title"
      className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none overflow-y-auto overscroll-contain border-0 bg-slate-950 p-0 text-slate-100"
    >
      <header className="sticky top-0 z-10 border-b border-slate-800 bg-slate-950 px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-4xl flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="back-office-match-positions-title" className="break-words text-lg font-semibold">
              {match.homeTeam} vs {match.awayTeam}
            </h2>
            {matchContext && <p className="mt-1 text-xs text-slate-400">{matchContext}</p>}
          </div>
          <form method="dialog">
            <button type="submit" className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800">
              Retour aux matchs
            </button>
          </form>
        </div>
      </header>
      <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
        {active.length || closed.length ? (
          <>
            <PositionList title="Positions actives" bets={active} resultLabel="Cashout estimé" resultFor={pnlFor}
              empty="Aucune position active." />
            <PositionList title="Positions clôturées" bets={closed} resultLabel="Résultat net" resultFor={closedPositionPnL}
              empty="Aucune position clôturée." />
          </>
        ) : <p className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-sm text-slate-400">
          Aucune position associée à ce match.
        </p>}
      </div>
    </dialog>
  );
}
