import { marketPresetsForSport } from './marketSports.js';

export const defaultFootballStrategyKeys = ['back-over15', 'lay-over25', 'lay-over35'];

const legacyPrefixes = {
  'back-over15': 'live-over15-',
  'lay-over25': 'live-lay-over25-',
};

const simulationMarkets = [
  { id: 'under-0-5', label: 'Under 0,5', goals: 1, rule: 'under' },
  { id: 'over-0-5', label: 'Over 0,5', goals: 1, rule: 'over' },
  { id: 'over-1-5', label: 'Over 1,5', goals: 2, rule: 'over' },
  { id: 'over-2-5', label: 'Over 2,5', goals: 3, rule: 'over' },
  { id: 'over-3-5', label: 'Over 3,5', goals: 4, rule: 'over' },
  { id: 'btts-yes', label: 'Les deux équipes marquent · Oui', rule: 'both-score' },
  { id: 'btts-no', label: 'Les deux équipes marquent · Non', rule: 'not-both-score' },
];

const marketNames = new Map(marketPresetsForSport('football').map(({ id, name }) => [id, name]));

export const footballStrategies = simulationMarkets.flatMap(({ id, label, goals, rule }) => (
  ['BACK', 'LAY'].map((type) => {
    const key = type.toLowerCase() + '-' + id.replaceAll('-', '');
    return {
      key, label: (type === 'BACK' ? 'Back ' : 'Lay ') + label, type, marketId: id,
      marketName: marketNames.get(id), goals, rule, prefix: legacyPrefixes[key] ?? `live-${key}-`,
    };
  })
));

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

export function footballSimulationTerms(setting, average) {
  if (setting?.source !== 'manual') return average;
  const entryOdds = Number(setting.entryOdds);
  const stake = Number(setting.stake);
  if (!Number.isFinite(entryOdds) || entryOdds < 1.01 || !Number.isFinite(stake) || stake < 0.01
    || !Number.isFinite(entryOdds * stake)) return null;
  return { entryOdds, stake };
}

function validScore(score) {
  return Number.isInteger(score?.home) && score.home >= 0
    && Number.isInteger(score?.away) && score.away >= 0;
}

function marketWon({ rule, goals }, { home, away }) {
  if (rule === 'over') return home + away >= goals;
  if (rule === 'under') return home + away < goals;
  const bothScored = home > 0 && away > 0;
  return rule === 'both-score' ? bothScored : !bothScored;
}

export function footballSimulationChanges({ scores, matches, active, closed, terms, today, now }) {
  const byMatchId = new Map(scores.map((score) => [score.matchId, score]));
  const usedIds = new Set([...active, ...closed].map(({ id }) => id));
  const enabled = footballStrategies.filter(({ key }) => terms[key]);
  const open = [];
  const settle = [];
  for (const match of matches) {
    const score = byMatchId.get(match.id);
    if (!score) continue;
    const elapsed = now - score.startTimestamp * 1000;
    if (match.sport !== 'football' || match.matchDate !== today || score.status !== 'STATUS_FIRST_HALF'
      || score.home !== 0 || score.away !== 0 || !(elapsed >= 0 && elapsed <= 5 * 60_000)) continue;
    for (const strategy of enabled) {
      const id = strategy.prefix + match.id;
      if (usedIds.has(id)) continue;
      usedIds.add(id);
      open.push({ id, match, strategy, ...terms[strategy.key] });
    }
  }
  for (const position of active) {
    const strategy = strategyForPosition(position);
    if (!strategy) continue;
    const score = byMatchId.get(position.matchId);
    if (score?.status === 'STATUS_FULL_TIME' && score.completed && validScore(score)) {
      const won = marketWon(strategy, score);
      settle.push({ position, won: strategy.type === 'BACK' ? won : !won });
    }
  }
  return { open, settle };
}
