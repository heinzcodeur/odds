export const over15Market = { id: 'over-1-5', name: 'Over 1.5 goals' };
const positionPrefix = 'live-over15-';

export function isOver15Simulation(position) {
  return position.tag === 'dry-run' && position.id.startsWith(positionPrefix);
}

export function over15Averages(positions, matches) {
  const footballIds = new Set(matches.filter(({ sport }) => sport === 'football').map(({ id }) => id));
  const sample = positions.filter((position) => position.type === 'BACK' && position.tag !== 'dry-run'
    && footballIds.has(position.matchId)
    && (position.marketId === over15Market.id || (position.marketId === 'default' && position.marketName === over15Market.name))
    && Number.isFinite(position.entryOdds) && position.entryOdds >= 1.01
    && Number.isFinite(position.stake) && position.stake >= 0.01);
  if (!sample.length) return null;
  const average = (key) => Math.round(sample.reduce((sum, item) => sum + item[key], 0) * 100 / sample.length) / 100;
  return { entryOdds: average('entryOdds'), stake: average('stake'), count: sample.length };
}

export function over15Changes({ scores, matches, active, closed, averages, enabled, today, now }) {
  const byMatchId = new Map(scores.map((score) => [score.matchId, score]));
  const usedIds = new Set([...active, ...closed].map(({ id }) => id));
  const open = [];
  const settle = [];
  for (const match of matches) {
    const score = byMatchId.get(match.id);
    if (!score) continue;
    const id = positionPrefix + match.id;
    const elapsed = now - score.startTimestamp * 1000;
    if (enabled && averages && !usedIds.has(id) && match.sport === 'football' && match.matchDate === today
      && score.status === 'STATUS_FIRST_HALF' && score.home === 0 && score.away === 0
      && elapsed >= 0 && elapsed <= 5 * 60_000) {
      open.push({ id, match });
    }
  }
  for (const position of active.filter(isOver15Simulation)) {
    const score = byMatchId.get(position.matchId);
    if (score?.status === 'STATUS_FULL_TIME' && score.completed
      && Number.isInteger(score.home) && score.home >= 0 && Number.isInteger(score.away) && score.away >= 0) {
      settle.push({ position, won: score.home + score.away >= 2 });
    }
  }
  return { open, settle };
}
