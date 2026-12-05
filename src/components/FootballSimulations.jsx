import React, { useEffect, useMemo, useRef, useState } from 'react';
import { defaultFootballStrategyKeys, footballSimulationTerms, footballStrategies, strategyForPosition } from '../utils/footballSimulations.js';

const parisDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' });
const strategiesByKey = new Map(footballStrategies.map((strategy) => [strategy.key, strategy]));
const inputClass = 'mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-slate-100';

function readSettings(storageKey) {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) ?? {};
  } catch {
    return {};
  }
}

export default function FootballSimulations({ profileId, ready, averages, active, onScores }) {
  const storageKey = `odds-football-simulations:${profileId}`;
  const [settings, setSettings] = useState(() => readSettings(storageKey));
  const [newStrategy, setNewStrategy] = useState('');
  const [scores, setScores] = useState(null);
  const [error, setError] = useState('');

  const pending = active.filter(strategyForPosition);
  const visibleKeys = new Set([
    ...defaultFootballStrategyKeys, ...Object.keys(settings),
    ...pending.map((position) => strategyForPosition(position).key),
  ]);
  const available = footballStrategies.filter(({ key }) => !visibleKeys.has(key));
  const terms = useMemo(() => Object.fromEntries(footballStrategies
    .filter(({ key }) => settings[key]?.enabled)
    .map(({ key }) => [key, footballSimulationTerms(settings[key], averages[key])])
    .filter(([, values]) => values)), [settings, averages]);
  const hasEnabledStrategy = Object.keys(terms).length > 0;
  const polling = ready && (hasEnabledStrategy || pending.length > 0);
  const latest = useRef({ terms, active, onScores });
  useEffect(() => { latest.current = { terms, active, onScores }; }, [terms, active, onScores]);
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(settings));
    } catch {
      // The settings still work for the current session.
    }
  }, [storageKey, settings]);

  function updateRule(key, changes) {
    setSettings((current) => ({
      ...current,
      [key]: { source: averages[key] ? 'history' : 'manual', ...current[key], ...changes },
    }));
  }

  function removeRule(key) {
    setSettings((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  useEffect(() => {
    if (!polling) return;
    const controller = new AbortController();
    let timer;
    async function refresh() {
      const today = parisDate.format(new Date());
      const watched = latest.current.active.filter(strategyForPosition);
      const dates = new Set(watched.map(({ matchDate }) => matchDate).filter(Boolean));
      if (Object.keys(latest.current.terms).length) dates.add(today);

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
        latest.current.onScores(available, latest.current.terms, today);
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

  return <section aria-labelledby="football-simulations-title" className="space-y-3">
    <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <h2 id="football-simulations-title" className="font-semibold text-slate-200">Simulations automatiques de football</h2>
      <p className="mt-1 text-xs text-slate-400">Garde OddsBoost ouvert pour suivre les matchs ESPN de ton calendrier.</p>
      {available.length > 0 && <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        if (!available.some(({ key }) => key === newStrategy)) return;
        updateRule(newStrategy, {});
        setNewStrategy('');
      }}>
        <label className="min-w-0 flex-1 text-xs text-slate-400">
          Type et marché
          <select className={inputClass} value={newStrategy} onChange={(event) => setNewStrategy(event.target.value)}>
            <option value="">Choisir un marché</option>
            {available.map(({ key, label }) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <button type="submit" disabled={!newStrategy}
          className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-40">
          Ajouter une règle
        </button>
      </form>}
    </div>

    {[...visibleKeys].map((key) => {
      const strategy = strategiesByKey.get(key);
      if (!strategy) return null;
      const { label, goals } = strategy;
      const average = averages[key];
      const rule = { source: average ? 'history' : 'manual', ...settings[key] };
      const amounts = footballSimulationTerms(rule, average);
      const positions = pending.filter((position) => strategyForPosition(position) === strategy);
      return <section key={key} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-slate-200">{label} · dry-run</h3>
          <label className="flex items-center gap-2 text-sm text-slate-200">
            <input type="checkbox" disabled={!ready || !amounts} checked={Boolean(rule.enabled && amounts)}
              onChange={(event) => updateRule(key, { enabled: event.target.checked })} />
            Ouvrir automatiquement
          </label>
        </div>

        <label className="block text-xs text-slate-400">
          Source de la cote et de la mise
          <select value={rule.source} className={inputClass}
            onChange={(event) => updateRule(key, { source: event.target.value })}>
            <option value="history">Moyennes de l’historique</option>
            <option value="manual">Valeurs manuelles</option>
          </select>
        </label>
        {rule.source === 'history' ? <p className="text-xs text-slate-400">{average
          ? `Cote moyenne ${average.entryOdds.toFixed(2)} · Mise moyenne ${average.stake.toFixed(2)} € · ${average.count} positions historiques`
          : 'Aucune position prod clôturée pour cette règle. Renseigne une cote et une mise manuelles.'}</p>
          : <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs text-slate-400">
              Cote d’entrée
              <input type="number" min="1.01" step="0.01" value={rule.entryOdds ?? ''} className={inputClass}
                onChange={(event) => updateRule(key, { entryOdds: event.target.value })} />
            </label>
            <label className="block text-xs text-slate-400">
              {strategy.type === 'LAY' ? 'Mise Lay (€)' : 'Mise (€)'}
              <input type="number" min="0.01" step="0.01" value={rule.stake ?? ''} className={inputClass}
                onChange={(event) => updateRule(key, { stake: event.target.value })} />
            </label>
          </div>}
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
        {!defaultFootballStrategyKeys.includes(key) && Object.hasOwn(settings, key) && (
          <button type="button" onClick={() => removeRule(key)} className="text-xs text-slate-400 hover:text-rose-300">
            Retirer la règle
          </button>
        )}
      </section>;
    })}
    {error && polling && <p role="status" className="text-xs text-amber-300">{error}</p>}
  </section>;
}
