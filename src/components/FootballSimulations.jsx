import React, { useEffect, useRef, useState } from 'react';
import { footballStrategies, strategyForPosition } from '../utils/footballSimulations.js';

const parisDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' });

export default function FootballSimulations({ ready, averages, active, onScores }) {
  const [enabled, setEnabled] = useState({});
  const [scores, setScores] = useState(null);
  const [error, setError] = useState('');
  const latest = useRef({ enabled, active, onScores });
  useEffect(() => { latest.current = { enabled, active, onScores }; }, [enabled, active, onScores]);
  const pending = active.filter(strategyForPosition);
  const hasEnabledStrategy = footballStrategies.some(({ key }) => enabled[key] && averages[key]);
  const polling = ready && (hasEnabledStrategy || pending.length > 0);

  useEffect(() => {
    if (!polling) return;
    const controller = new AbortController();
    let timer;
    async function refresh() {
      const today = parisDate.format(new Date());
      const watched = latest.current.active.filter(strategyForPosition);
      const dates = new Set(watched.map(({ matchDate }) => matchDate).filter(Boolean));
      if (Object.values(latest.current.enabled).some(Boolean)) dates.add(today);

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

  return <div className="space-y-3">
    {footballStrategies.map((strategy) => {
      const { key, label, goals } = strategy;
      const average = averages[key];
      const positions = pending.filter((position) => strategyForPosition(position) === strategy);
      return <section key={key} className="space-y-2 rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-slate-200">{label} · dry-run</h3>
          <label className="flex items-center gap-2 text-sm text-slate-200">
            <input type="checkbox" disabled={!ready || !average} checked={Boolean(enabled[key] && average)} onChange={(event) => {
              const checked = event.target.checked;
              setEnabled((current) => ({ ...current, [key]: checked }));
            }} />
            Ouvrir automatiquement
          </label>
        </div>
        <p className="text-xs text-slate-400">{average
          ? `Cote moyenne ${average.entryOdds.toFixed(2)} · Mise moyenne ${average.stake.toFixed(2)} € · ${average.count} positions historiques`
          : `Ouverture automatique indisponible : aucun ${label} de football clôturé en prod dans ce profil.`}</p>
        {enabled[key] && average && <p className="text-xs text-slate-400">Laisse OddsBoost ouvert pour suivre les matchs ESPN déjà dans ton calendrier.</p>}
        {positions.length > 0 && <ul className="space-y-1 text-sm text-slate-200">
          {positions.map((position) => {
            const score = scores?.get(position.matchId);
            const hasScore = Number.isInteger(score?.home) && Number.isInteger(score?.away);
            return <li key={position.id}>
              {position.matchName} · {hasScore ? `${score.home}–${score.away} ${score.clock ?? ''}` : 'Score en attente'}
              {hasScore && score.home + score.away >= goals ? ' · Seuil atteint' : ''}
            </li>;
          })}
        </ul>}
      </section>;
    })}
    {error && polling && <p role="status" className="text-xs text-amber-300">{error}</p>}
  </div>;
}
