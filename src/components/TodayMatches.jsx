import React, { useEffect, useRef, useState } from 'react';

const parisClock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Paris',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23',
});

export default function TodayMatches({ matches, selectedMatchId, onSelectMatch, loaded, onImport }) {
  const [now, setNow] = useState(Date.now);
  const [sportFilter, setSportFilter] = useState('all');
  const latestImport = useRef(onImport);
  useEffect(() => { latestImport.current = onImport; }, [onImport]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const parisTime = parisClock.format(now);
  const today = parisTime.slice(0, 10);
  const importDay = loaded && parisTime.slice(11, 13) >= '10' ? today : null;
  useEffect(() => {
    if (!importDay) return;
    const controller = new AbortController();
    let retry;
    async function loadTodayMatches() {
      const results = await Promise.all(['football', 'basketball'].map(async (sport) => {
        try {
          const response = await fetch(`/api/fixtures/today?sport=${sport}`, {
            cache: 'no-store', signal: controller.signal,
          });
          const data = await response.json();
          if (!response.ok || data.date !== importDay || !Array.isArray(data.fixtures)) {
            throw new Error(`Calendrier ${sport} indisponible.`);
          }
          return { fixtures: data.fixtures, failed: false };
        } catch {
          return { fixtures: [], failed: true };
        }
      }));
      if (controller.signal.aborted) return;
      latestImport.current(results.flatMap(({ fixtures }) => fixtures));
      if (results.some(({ failed }) => failed)) retry = window.setTimeout(loadTodayMatches, 60_000);
    }
    loadTodayMatches();
    return () => {
      controller.abort();
      window.clearTimeout(retry);
    };
  }, [importDay]);
  const parisNow = parisTime.replace(' ', 'T');
  const nextDayCutoff = parisClock.format(now + 24 * 60 * 60_000).replace(' ', 'T');
  const cutoff = parisClock.format(now - 135 * 60_000).replace(' ', 'T');
  const todayMatches = matches
    .filter(({ matchDate, matchTime, sport }) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(matchDate)
        || !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(matchTime)) return false;
      const startsAt = `${matchDate}T${matchTime.length === 5 ? matchTime + ':00' : matchTime}`;
      return (matchDate === today && startsAt > cutoff)
        || (sport === 'basketball' && startsAt > parisNow && startsAt <= nextDayCutoff);
    })
    .sort((a, b) => `${a.matchDate}T${a.matchTime}`.localeCompare(`${b.matchDate}T${b.matchTime}`));
  const upcoming = todayMatches.filter((match) => sportFilter === 'all'
    || (match.sport ?? 'football') === sportFilter);

  return (
    <section id="today-matches" tabIndex={-1} aria-labelledby="today-matches-title" className="order-1 shrink-0 scroll-mt-32 rounded-2xl border border-slate-800 bg-slate-900 p-4 shadow-xl lg:p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 id="today-matches-title" className="text-base font-semibold text-slate-200">Matchs du jour</h3>
        <label className="sr-only" htmlFor="today-matches-sport">Filtrer les matchs par sport</label>
        <select id="today-matches-sport" value={sportFilter} onChange={(event) => setSportFilter(event.target.value)}
          className="max-w-32 rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 text-[10px] text-slate-300">
          <option value="all">Tous</option>
          <option value="football">Football</option>
          <option value="basketball">Basket</option>
        </select>
      </div>
      {upcoming.length ? (
        <ul className="max-h-[23.25rem] space-y-1.5 overflow-y-auto lg:max-h-44 lg:space-y-2">
          {upcoming.map((match) => (
            <li key={match.id}>
              <button type="button" aria-pressed={match.id === selectedMatchId} onClick={() => onSelectMatch(match.id)}
                className="flex h-12 w-full items-center gap-3 rounded-lg border border-slate-800 bg-slate-950 px-3 py-1 text-left text-sm leading-tight text-slate-200 hover:border-indigo-400 aria-pressed:border-indigo-500 lg:h-auto lg:py-2 lg:leading-normal">
                <span className="shrink-0 font-mono text-indigo-300">
                  {match.matchDate !== today && <span className="mr-1 text-[10px] text-slate-400">{match.matchDate.slice(8, 10)}/{match.matchDate.slice(5, 7)}</span>}
                  {match.matchTime.slice(0, 5)}
                </span>
                <span className="line-clamp-2 min-w-0 break-words lg:line-clamp-none">{match.homeTeam} – {match.awayTeam}</span>
                <span className="ml-auto shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-400">
                  {match.sport === 'basketball' ? 'Basket' : 'Football'}
                </span>
                {match.id.startsWith('demo-kickoff-') && (
                  <span className="shrink-0 text-xs text-slate-400">
                    {parisTime.slice(11, 16) < match.matchTime.slice(0, 5) ? 'Test à venir' : 'Test démarré'}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-slate-400">{todayMatches.length
        ? 'Aucun match pour ce sport.'
        : 'Aucun match à afficher.'}</p>}
    </section>
  );
}
