// A zero exit quote records a total win. Market quotes are at least 1.01.
export const TOTAL_WIN_EXIT_ODDS = 0;

export function formatExitOdds(exitOdds) {
  if (exitOdds === null) return 'Perte totale';
  if (exitOdds === TOTAL_WIN_EXIT_ODDS) return 'Gain total';
  return exitOdds.toFixed(2);
}

export function oppositeOpeningOdds(entryOdds) {
  const quotedOdds = Number(entryOdds.toFixed(2));
  return Math.max(1.01, Number((quotedOdds - 0.01).toFixed(2)));
}

export function calculatePnL(type, entryOdds, currentOdds, amount) {
  // A closed position with no exit quote was settled at a total loss.
  if (currentOdds === null) {
    const { liability, matchedStake } = getPositionAmounts(type, entryOdds, amount);
    return -Number((type === 'LAY' ? liability : matchedStake).toFixed(2));
  }
  if (currentOdds === TOTAL_WIN_EXIT_ODDS) {
    return Number(maxPositionProfit(type, entryOdds, amount).toFixed(2));
  }
  if (type === 'LAY') {
    const target = Number(entryOdds) + 1;
    // Decimal quotes can land a fraction below the threshold in binary arithmetic.
    if (currentOdds >= target - Number.EPSILON * target) return Number(amount);
  }
  const oddsChange = type === 'LAY' ? currentOdds - entryOdds : entryOdds - currentOdds;
  return Math.min(amount * oddsChange, maxPositionProfit(type, entryOdds, amount));
}

export function closedPositionPnL(bet) {
  if (Number.isFinite(bet.finalPnL)) return bet.finalPnL;
  return calculatePnL(bet.type, Number(bet.entryOdds), bet.exitOdds, Number(bet.stake));
}

export function maxPositionProfit(type, entryOdds, amount) {
  return type === 'LAY' ? amount : amount * Math.max(0, entryOdds - 1);
}

export function getPositionAmounts(type, entryOdds, amount) {
  if (type === 'LAY') {
    const matchedStake = amount;
    return { liability: matchedStake * Math.max(0, entryOdds - 1), matchedStake };
  }
  return { liability: 0, matchedStake: amount };
}

export function formatTimer(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
}

export function timestamp(date = new Date()) {
  return date.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function formatMatchDate(date, time = '') {
  if (!date) return '';
  const formattedDate = /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`
    : date;
  return `${formattedDate}${time ? ` · ${time}` : ''}`;
}


const matchDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
});
const matchTimeFormatter = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function defaultMatchSchedule(now = new Date()) {
  const parts = Object.fromEntries(matchDateFormatter.formatToParts(now).map(({ type, value }) => [type, value]));
  return {
    matchDate: `${parts.year}-${parts.month}-${parts.day}`,
    matchTime: matchTimeFormatter.format(new Date(now.getTime() - 3_600_000)),
  };
}

export function localDateKey(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-');
}

export function closureDateTime(closedAt) {
  if (!/^\d{4}-\d{2}-\d{2}T/.test(closedAt)) return null;
  const date = new Date(closedAt);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function closedAtLabel(bet) {
  const date = closureDateTime(bet.closedAt);
  return date ? date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'medium' }) : bet.closedAt;
}

export function positionDurationLabel(bet) {
  const closedAt = closureDateTime(bet.closedAt);
  const openedAt = closureDateTime(bet.openedAt);
  // Older manual positions encoded the opening time in their ID.
  const legacyOpening = /^(\d{13})-0\.\d+$/.exec(bet.id);
  const openingTime = openedAt?.getTime() ?? (legacyOpening ? Number(legacyOpening[1]) : NaN);
  const elapsed = closedAt ? closedAt.getTime() - openingTime : NaN;
  if (!Number.isFinite(elapsed) || elapsed < 0) return 'Durée indisponible';

  const seconds = Math.floor(elapsed / 1000);
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds / 3600) % 24;
  const minutes = Math.floor(seconds / 60) % 60;
  const parts = [
    days && `${days} j`,
    hours && `${hours} h`,
    minutes && `${minutes} min`,
    `${seconds % 60} s`,
  ];
  return parts.filter(Boolean).join(' ');
}

export function historyDateKey(bet) {
  const date = closureDateTime(bet.closedAt);
  if (date) return localDateKey(date);
  return /^\d{4}-\d{2}-\d{2}$/.test(bet.matchDate) ? bet.matchDate : '';
}

export function matchesHistoryPeriod(bet, from, to) {
  if (!from && !to) return true;
  const date = historyDateKey(bet);
  return Boolean(date && (!from || date >= from) && (!to || date <= to));
}


export function participantNameKey(name) {
  return name.trim().normalize('NFC').toLocaleLowerCase('fr');
}

export const MATCH_SPORTS = Object.freeze({
  football: 'Football',
  basketball: 'Basket',
  tennis: 'Tennis',
  other: 'Autre',
});

function parisDateKey(date) {
  const parts = Object.fromEntries(matchDateFormatter.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function matchStartsAfter(match, cutoff) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(match.matchDate ?? '')
    || !/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(match.matchTime ?? '')) return false;
  const seconds = String(cutoff.getUTCSeconds()).padStart(2, '0');
  const kickoff = match.matchTime.length === 5 ? match.matchTime + ':00' : match.matchTime;
  return `${match.matchDate}T${kickoff}` > `${parisDateKey(cutoff)}T${matchTimeFormatter.format(cutoff)}:${seconds}`;
}

export function matchAvailableForCombinedBets(match, now = new Date()) {
  return matchStartsAfter(match, now);
}

export function matchAvailableForAutomaticBets(match, now = new Date()) {
  return match.matchDate === parisDateKey(now)
    && matchStartsAfter(match, new Date(now.getTime() - 2 * 60 * 60 * 1000));
}
