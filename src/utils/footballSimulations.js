export const footballStrategies = [
  { key: 'back-over15', label: 'Back Over 1,5', type: 'BACK', marketId: 'over-1-5', marketName: 'Over 1.5 goals', goals: 2, prefix: 'live-over15-' },
  { key: 'lay-over25', label: 'Lay Over 2,5', type: 'LAY', marketId: 'over-2-5', marketName: 'Over 2.5 goals', goals: 3, prefix: 'live-lay-over25-' },
];

export function strategyForPosition(position) {
  if (position.tag !== 'dry-run') return undefined;
  return footballStrategies.find(({ prefix }) => position.id.startsWith(prefix));
}

export function footballSimulationAverages(closedPositions, matches, strategy) {
  const footballIds = new Set(matches.filter(({ sport }) => sport === 'football').map(({ id }) => id));
  const sample = closedPositions.filter((position) => position.type === strategy.type && position.tag === 'prod'
    && footballIds.has(position.matchId)
    && (position.marketId === strategy.marketId || (position.marketId === 'default' && position.marketName === strategy.marketName))
    && Number.isFinite(position.entryOdds) && position.entryOdds >= 1.01
    && Number.isFinite(position.stake) && position.stake >= 0.01);
  if (!sample.length) return null;
  const average = (key) => Math.round(sample.reduce((sum, item) => sum + item[key], 0) * 100 / sample.length) / 100;
  return { entryOdds: average('entryOdds'), stake: average('stake'), count: sample.length };
}

export function footballSimulationChanges({ scores, matches, active, closed, averages, enabled, today, now }) {
  const byMatchId = new Map(scores.map((score) => [score.matchId, score]));
  const usedIds = new Set([...active, ...closed].map(({ id }) => id));
  const open = [];
  const settle = [];
  for (const match of matches) {
    const score = byMatchId.get(match.id);
    if (!score) continue;
    const elapsed = now - score.startTimestamp * 1000;
    if (match.sport !== 'football' || match.matchDate !== today || score.status !== 'STATUS_FIRST_HALF'
      || score.home !== 0 || score.away !== 0 || !(elapsed >= 0 && elapsed <= 5 * 60_000)) continue;
    for (const strategy of footballStrategies) {
      const id = strategy.prefix + match.id;
      if (enabled[strategy.key] && averages[strategy.key] && !usedIds.has(id)) open.push({ id, match, strategy });
    }
  }
  for (const position of active) {
    const strategy = strategyForPosition(position);
    if (!strategy) continue;
    const score = byMatchId.get(position.matchId);
    if (score?.status === 'STATUS_FULL_TIME' && score.completed
      && Number.isInteger(score.home) && score.home >= 0 && Number.isInteger(score.away) && score.away >= 0) {
      const over = score.home + score.away >= strategy.goals;
      settle.push({ position, won: strategy.type === 'BACK' ? over : !over });
    }
  }
  return { open, settle };
}
