import { localDateKey } from './footapi-daily.js';

const requests = new Map();

export function footballScores(date) {
  const now = Date.now();
  for (const [day, entry] of requests) {
    if (entry.expires <= now) requests.delete(day);
  }
  if (requests.has(date)) return requests.get(date).promise;

  // ESPN groups matches by US date. Paris's early matches can be on the previous page.
  const previous = new Date(`${date}T00:00:00Z`);
  previous.setUTCDate(previous.getUTCDate() - 1);
  const promise = Promise.all([previous.toISOString().slice(0, 10), date].map(async (day) => {
    const url = new URL('https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard');
    url.search = new URLSearchParams({ dates: day.replaceAll('-', ''), limit: '500' });
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`Scores ESPN indisponibles (HTTP ${response.status}).`);
    const data = await response.json();
    if (!Array.isArray(data.events)) throw new Error('Scores ESPN illisibles.');
    return data.events;
  })).then((pages) => {
    const byId = new Map();
    for (const event of pages.flat()) {
      const start = new Date(event.date);
      if (!event.id || !Number.isFinite(start.getTime()) || localDateKey(start) !== date) continue;
      const competitors = event.competitions?.[0]?.competitors;
      const goals = (side) => {
        const value = competitors?.find(({ homeAway }) => homeAway === side)?.score;
        return /^\d+$/.test(String(value)) ? Number(value) : null;
      };
      const matchId = `fixture-espn-${event.id}`;
      byId.set(matchId, {
        matchId, startTimestamp: start.getTime() / 1000, home: goals('home'), away: goals('away'),
        status: event.status?.type?.name, completed: event.status?.type?.completed === true,
        clock: event.status?.displayClock,
      });
    }
    return [...byId.values()];
  });
  requests.set(date, { expires: now + 25_000, promise });
  promise.catch(() => {
    if (requests.get(date)?.promise === promise) requests.delete(date);
  });
  return promise;
}
