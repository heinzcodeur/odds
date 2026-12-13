import React, { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { closedAtLabel, formatExitOdds, formatMatchDate, getPositionAmounts, maxPositionProfit, positionDurationLabel } from '../utils/betting.js';

const euros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const signedEuros = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', signDisplay: 'exceptZero' });

export default function PositionDetails({
  bet, result, onClose, onComment, match, closed = true, exitOdds = bet.exitOdds,
  backLabel = 'Retour à l’historique',
}) {
  const [comment, setComment] = useState(bet.comment ?? '');
  const [commentError, setCommentError] = useState('');
  const { liability, matchedStake } = getPositionAmounts(bet.type, bet.entryOdds, bet.stake);
  const exitLabel = closed ? 'Cote de sortie' : 'Cote cashout';
  const exitValue = Number.isFinite(exitOdds) || (closed && exitOdds === null)
    ? formatExitOdds(exitOdds) : 'Non renseignée';
  const matchName = bet.matchName || (match ? `${match.homeTeam} vs ${match.awayTeam}` : 'Match non renseigné');
  const fields = [
    ['Marché', bet.marketName || 'Non renseigné'],
    ['Type de position', bet.type === 'LAY' ? 'Contre (Lay)' : 'Pour (Back)'],
    ['Date du match', formatMatchDate(bet.matchDate || match?.matchDate, bet.matchTime || match?.matchTime) || 'Non renseignée'],
    ['Score du match', '1-1'],
    ['Ouverture', bet.timestamp || 'Non renseignée'],
    ['Cote d’entrée', bet.entryOdds.toFixed(2)],
    [exitLabel, exitValue],
    [bet.type === 'LAY' ? 'Mise Lay' : 'Mise Back', euros.format(matchedStake)],
    ...(bet.type === 'LAY' ? [['Liability', euros.format(liability)]] : []),
    ...(closed ? [
      ['Coupure', closedAtLabel(bet) || 'Non renseignée'],
      ['Survie de position', positionDurationLabel(bet)],
    ] : []),
    ['Gain net maximal', euros.format(maxPositionProfit(bet.type, bet.entryOdds, bet.stake))],
  ];
  return (
    <dialog
      ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal(); }}
      onClose={onClose}
      onKeyDown={(event) => { if (event.key === 'Escape') event.stopPropagation(); }}
      aria-labelledby="position-details-title"
      className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none overflow-y-auto overscroll-contain border-0 bg-slate-950 p-0 text-slate-100"
    >
      <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-8">
        <form method="dialog">
          <button type="submit" className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm hover:bg-slate-800">
            <ArrowLeft aria-hidden="true" className="h-4 w-4" /> {backLabel}
          </button>
        </form>
        <header className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
          <h2 id="position-details-title" className="text-sm font-medium text-slate-400">{closed ? 'Détail de la position fermée' : 'Détail de la position active'}</h2>
          <p className="mt-1 break-words text-2xl font-bold">{matchName}</p>
          <p className="mt-4 text-sm text-slate-400">{closed ? 'Résultat net' : 'Cashout estimé'}</p>
          <p className={`text-3xl font-bold tabular-nums ${result > 0 ? 'text-emerald-400' : result < 0 ? 'text-rose-400' : 'text-slate-100'}`}>
            {Number.isFinite(result) ? signedEuros.format(result) : '—'}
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
        {onComment ? <form className="space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-4" onSubmit={(event) => {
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
        </form> : bet.comment && (
          <section className="space-y-2 rounded-xl border border-slate-800 bg-slate-900 p-4">
            <h3 className="text-sm font-medium">Commentaire</h3>
            <p className="whitespace-pre-wrap break-words text-sm text-slate-300">{bet.comment}</p>
          </section>
        )}
      </div>
    </dialog>
  );
}
