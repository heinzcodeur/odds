import React, { useEffect, useRef, useState } from 'react';
import { isOver15Simulation } from '../utils/over15Simulation.js';

const parisDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' });

export default function Over15Simulation({ ready, averages, active, onScores }) {
  const [enabled, setEnabled] = useState(false);
  const [scores, setScores] = useState(null);
  const [error, setError] = useState('');
  const latest = useRef({ enabled, active, onScores });
  useEffect(() => { latest.current = { enabled, active, onScores }; }, [enabled, active, onScores]);
  const pending = active.filter(isOver15Simulation);
  const polling = ready && ((enabled && Boolean(averages)) || pending.length > 0);

  useEffect(() => {
    if (!polling) return;
    const controller = new AbortController();
    let timer;
    async function refresh() {
      const today = parisDate.format(new Date());
      const watched = latest.current.active.filter(isOver15Simulation);
      const dates = new Set(watched.map(({ matchDate }) => matchDate).filter(Boolean));
      if (latest.current.enabled) dates.add(today);

      try {
        const results = await Promise.allSettled([...dates].map(async (date) => {
          const response = await fetch(`/api/fixtures/today?view=scores&date=${encodeURIComponent(date)}`, {
            signal: controller.signal, cache: 'no-store',
          });
          const data = await response.json();
          if (!response.ok || !Array.isArray(data.scores)) throw new Error('Scores indisponibles.');
          return data.scores;
        }));
        if (controller.signal.aborted) return;
        const available = results.flatMap((result) => result.status === 'fulfilled' ? result.value : []);
        latest.current.onScores(available, latest.current.enabled, today);
        setScores(new Map(available.map((score) => [score.matchId, score])));
        setError(results.some((result) => result.status === 'rejected') ? 'Certains scores ESPN sont indisponibles. Nouvel essai dans 30 secondes.' : '');
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(refresh, 30_000);
      }
    }
    void refresh();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [polling]);

  return <section className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900 p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-semibold text-slate-200">Back Over 1,5 · dry-run</h3>
      <label className="flex items-center gap-2 text-sm text-slate-200">
        <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
        Ouvrir automatiquement
      </label>
    </div>
    <p className="text-xs text-slate-400">{averages
      ? `Cote moyenne ${averages.entryOdds.toFixed(2)} · Mise moyenne ${averages.stake.toFixed(2)} € · ${averages.count} positions historiques`
      : 'Aucun Back Over 1,5 de football dans l’historique pour calculer les moyennes.'}</p>
    {enabled && <p className="text-xs text-slate-400">Laisse OddsBoost ouvert pour suivre les matchs ESPN déjà dans ton calendrier.</p>}
    {error && polling && <p role="status" className="text-xs text-amber-300">{error}</p>}
    {pending.length > 0 && <ul className="space-y-1 text-sm text-slate-200">
      {pending.map((position) => {
        const score = scores?.get(position.matchId);
        const hasScore = Number.isInteger(score?.home) && Number.isInteger(score?.away);
        return <li key={position.id}>
          {position.matchName} · {hasScore ? `${score.home}–${score.away} ${score.clock ?? ''}` : 'Score en attente'}
          {hasScore && score.home + score.away >= 2 ? ' · Seuil atteint' : ''}
        </li>;
      })}
    </ul>}
  </section>;
}
