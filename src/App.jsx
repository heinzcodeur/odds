import FootballSimulations from './components/FootballSimulations.jsx';
import { footballSimulationAverages, footballSimulationChanges, footballStrategies, strategyForPosition } from './utils/footballSimulations.js';
import CombinedBets from './components/CombinedBets.jsx';
import { combinedSummary, validateCombinedTickets } from './utils/combinedBets.js';
import AutomaticBets from './components/AutomaticBets.jsx';
import { defaultMarketForSport, marketFitsSport, footballMarketOptions, marketCategory } from './utils/marketSports.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import Header from './components/Header.jsx';
import MatchCard from './components/MatchCard.jsx';
import BetForm from './components/BetForm.jsx';
import ActiveBets from './components/ActiveBets.jsx';
import BetHistory from './components/BetHistory.jsx';
import BackOffice from './components/BackOffice.jsx';
import TodayMatches from './components/TodayMatches.jsx';
import { History, X } from 'lucide-react';
import useMatchTimer from './hooks/useMatchTimer.js';
import { calculatePnL, TOTAL_WIN_EXIT_ODDS, maxPositionProfit, participantNameKey, timestamp, oppositeOpeningOdds, matchAvailableForAutomaticBets, matchAvailableForCombinedBets } from './utils/betting.js';

const DEFAULT_MARKET = defaultMarketForSport('football');

function marketsForMatch(match, fallback = []) {
  const markets = match.markets?.length ? match.markets : match.sport ? [] : fallback;
  return markets.some(({ id }) => marketFitsSport(id, match.sport))
    ? markets : [...markets, defaultMarketForSport(match.sport)];
}

function newItems(items, additions) {
  const known = new Set(items.map(({ id }) => id));
  return additions.filter(({ id }) => {
    if (known.has(id)) return false;
    known.add(id);
    return true;
  });
}

function appendNewItems(items, additions) {
  return [...items, ...newItems(items, additions)];
}

function mergeKickoffPositions(items, sync) {
  const additions = [...sync].reverse().flatMap(({ positions }) => positions);
  return [...newItems(items, additions), ...items];
}

function mergeKickoffMarketsInMatch(match, sync) {
  const additions = sync.flatMap(({ matches }) => matches.find(({ id }) => id === match.id)?.markets ?? []);
  return additions.length ? { ...match, markets: appendNewItems(match.markets ?? [], additions) } : match;
}

export default function App({ onLogout, logoutPending, profile, profiles, onSwitchProfile, onCreateProfile }) {
  const [confirmExit, setConfirmExit] = useState(false);
  const localKickoffs = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
  const [kickoffPlans, setKickoffPlans] = useState([]);
  const [kickoffConnected, setKickoffConnected] = useState(false);
  const kickoffOverlay = useRef([]);


  useEffect(() => {
    if (!window.history.state?.oddsExitGuard) {
      window.history.pushState({ ...window.history.state, oddsExitGuard: true }, '');
    }
    const handleBack = () => {
      if (window.history.state?.oddsExitGuard) return;
      window.history.pushState({ ...window.history.state, oddsExitGuard: true }, '');
      setConfirmExit(true);
    };
    window.addEventListener('popstate', handleBack);
    return () => window.removeEventListener('popstate', handleBack);
  }, []);

  const leaveApp = () => {
    setConfirmExit(false);
    window.history.go(-2);
  };

  const [bankroll, setBankroll] = useState(1000);
  const [marketCatalog, setMarketCatalog] = useState([]);
  const pendingMarketChanges = useRef(new Map());
  const pendingCatalogDeletions = useRef(new Map());
  const [teamCatalog, setTeamCatalog] = useState([]);
  const [markets, setMarkets] = useState([DEFAULT_MARKET]);
  const marketsRef = useRef(markets);
  marketsRef.current = markets;
  const [selectedMarketId, setSelectedMarketId] = useState(DEFAULT_MARKET.id);
  const selectedMarket = markets.find((item) => item.id === selectedMarketId) ?? markets[0] ?? DEFAULT_MARKET;
  const [matches, setMatches] = useState([{ id: 'legacy-match', homeTeam: 'Real Madrid', awayTeam: 'Manchester City', matchDate: '', markets: [DEFAULT_MARKET] }]);
  const [positionsMatchId, setPositionsMatchId] = useState(null);
  const [matchConfiguration, setMatchConfiguration] = useState('hidden');
  const [selectedMatchId, setSelectedMatchId] = useState('legacy-match');
  const participants = [...new Set([
    ...teamCatalog.map(({ name }) => name),
    ...matches.flatMap(({ homeTeam, awayTeam }) => [homeTeam, awayTeam]),
  ].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  const currentMatch = matches.find((item) => item.id === selectedMatchId) ?? matches[0];
  const sport = currentMatch?.sport;
  const availableMarkets = markets.filter(({ id }) => marketFitsSport(id, sport));
  const availableMarketCatalog = sport ? marketCatalog.filter((item) => {
    const category = marketCategory(item, matches);
    return category === sport || (!category && matches.some((match) =>
      match.sport === sport && match.markets?.some(({ id }) => id === item.id)));
  }) : marketCatalog;

  useEffect(() => {
    if (!currentMatch || availableMarkets.some(({ id }) => id === selectedMarketId)) return;
    const next = marketsForMatch({ ...currentMatch, markets });
    marketsRef.current = next;
    setMarkets(next);
    setSelectedMarketId(next.find(({ id }) => marketFitsSport(id, sport)).id);
  }, [sport, selectedMatchId, markets, selectedMarketId]);

  const homeTeam = currentMatch?.homeTeam ?? '';
  const awayTeam = currentMatch?.awayTeam ?? '';
  const teams = [homeTeam, awayTeam];
  const market = selectedMarket.name;
  const backOdds = Number(selectedMarket.backOdds);
  const layOdds = Number(selectedMarket.layOdds);
  const updateSelectedMarket = (changes) => {
    const current = marketsRef.current;
    const previous = current.find((item) => item.id === selectedMarketId);
    const next = current.map((item) => item.id === selectedMarketId ? { ...item, ...changes } : item);
    marketsRef.current = next;
    setMarkets(next);
    setMatches((items) => items.map((item) => item.id === selectedMatchId ? { ...item, markets: next } : item));

    const adjustedBackOdds = changes.backOdds;
    if (!previous || !Number.isFinite(adjustedBackOdds) || adjustedBackOdds === Number(previous.backOdds)) return;
    const reachedMaximum = matchingLayBets.filter((bet) => !bet.targetProfit && !strategyForPosition(bet) &&
      calculatePnL(bet.type, bet.entryOdds, adjustedBackOdds, bet.stake) >= maxPositionProfit(bet.type, bet.entryOdds, bet.stake));
    if (!reachedMaximum.length) return;

    saveImmediately.current = true;
    reachedMaximum.forEach((bet) => closePosition(bet, adjustedBackOdds));
    setBetNotice(reachedMaximum.length === 1
      ? 'Position Lay coupée automatiquement au gain maximal.'
      : `${reachedMaximum.length} positions Lay coupées automatiquement au gain maximal.`);
  };
  const setBackOdds = (value) => updateSelectedMarket({ backOdds: Number(value) });
  const setLayOdds = (value) => updateSelectedMarket({ layOdds: Number(value) });
  const setMarket = (value) => updateSelectedMarket({ name: String(value) });
  const [lastIncrease, setLastIncrease] = useState(false);
  const [betType, setBetType] = useState('LAY');
  const entryOdds = betType === 'BACK' ? backOdds : layOdds;
  const [stake, setStake] = useState(100);
  const [combinedBets, setCombinedBets] = useState([]);
  const [activeBets, setActiveBets] = useState([]);
  const [closedBets, setClosedBets] = useState([]);
  const [activePositionsOpen, setActivePositionsOpen] = useState(false);
  const activePositionsDialog = useRef(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [backOfficeTab, setBackOfficeTab] = useState(null);
  const [betError, setBetError] = useState('');
  const [betNotice, setBetNotice] = useState('');
  const [loaded, setLoaded] = useState(false);
  const saveQueue = useRef(Promise.resolve());
  const saveTimeout = useRef();
  const latestSave = useRef();
  const stateRevision = useRef();
  const saveConflict = useRef(false);
  const saveQueued = useRef(false);
  const saveImmediately = useRef(false);
  const [saveStatus, setSaveStatus] = useState('Chargement de la base…');

  useEffect(() => {
    if (!historyOpen) return undefined;
    const closeOnEscape = (event) => { if (event.key === 'Escape') setHistoryOpen(false); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [historyOpen]);
  const { secondsLeft, elapsedMinutes, isRunning, setIsRunning, reset: resetTimer, fastForward, restore } = useMatchTimer((amount) => {
    updateSelectedMarket({
      backOdds: Number((backOdds + amount).toFixed(2)),
      layOdds: Number((layOdds + amount).toFixed(2)),
    });
    setLastIncrease(true);
  });

  const addMarkets = (input) => {
    const additions = Array.isArray(input) ? input : [input];
    const next = marketsRef.current.map((item) => ({ ...item }));
    let firstAdded = null;
    for (const preset of additions) {
      let item = next.find((marketItem) => marketItem.id === preset.id);
      if (!item) {
        if (next.length >= 30) continue;
        const name = marketCatalog.find((market) => market.id === preset.id)?.name ?? preset.name;
        item = { ...preset, name, backOdds: 1.25, layOdds: 1.26 };
        next.push(item);
      }
      if (!firstAdded) firstAdded = item;
    }
    if (firstAdded) {
      marketsRef.current = next;
      setMarkets(next);
      setMatches((items) => items.map((matchItem) => matchItem.id === selectedMatchId ? { ...matchItem, markets: next } : matchItem));
      setSelectedMarketId(firstAdded.id);
      setMarketCatalog((catalog) => {
        const definitions = new Map(catalog.map((item) => [item.id, item]));
        for (const { id, name } of next) {
          if (!definitions.has(id)) definitions.set(id, { id, name });
        }
        return [...definitions.values()];
      });
    }
  };

  useEffect(() => {
    fetch('/api/state', { headers: { 'X-Odds-Profile': profile.id } })
      .then(async (response) => {
        const state = await response.json();
        if (!response.ok) throw new Error(state.error || 'Lecture de la base impossible');
        return state;
      })
      .then((state) => {
        stateRevision.current = state.revision;
        const loadedMarkets = Array.isArray(state.markets) && state.markets.length
          ? state.markets : [{ ...DEFAULT_MARKET, name: state.market ?? DEFAULT_MARKET.name, backOdds: state.backOdds ?? state.odds ?? DEFAULT_MARKET.backOdds, layOdds: state.layOdds ?? DEFAULT_MARKET.layOdds }];
        const loadedMatches = Array.isArray(state.matches) ? state.matches : [{ id: 'legacy-match', homeTeam: state.teams?.[0] ?? 'Real Madrid', awayTeam: state.teams?.[1] ?? 'Manchester City', matchDate: '', markets: loadedMarkets }];
        const realMatches = loadedMatches.filter((item) => !String(item.id).startsWith('demo-'));
        const datedMatches = realMatches.filter((item) => Number.isFinite(Date.parse(item.matchDate ?? '')));
        const latestMatch = [...(datedMatches.length ? datedMatches : realMatches.length ? realMatches : loadedMatches)]
          .sort((a, b) => Date.parse(b.matchDate ?? '') - Date.parse(a.matchDate ?? ''))[0];
        const chosenMatchId = loadedMatches.some((item) => item.id === state.selectedMatchId)
          ? state.selectedMatchId : latestMatch?.id ?? loadedMatches[0]?.id;
        const activeMatch = loadedMatches.find((item) => item.id === chosenMatchId) ?? loadedMatches[0];
        const chosenMarkets = activeMatch ? marketsForMatch(activeMatch, loadedMarkets) : loadedMarkets;
        const compatibleMarkets = chosenMarkets.filter(({ id }) => marketFitsSport(id, activeMatch?.sport));
        const chosenMarketId = compatibleMarkets.find(({ id }) => id === state.selectedMarketId)?.id ?? compatibleMarkets[0].id;
        marketsRef.current = chosenMarkets;
        setMatches(loadedMatches.map((item) => item.id === chosenMatchId ? { ...item, markets: chosenMarkets } : item));
        setSelectedMatchId(chosenMatchId ?? '');
        setMarkets(chosenMarkets);
        setMarketCatalog(state.marketCatalog ?? []);
        setTeamCatalog(state.teamCatalog ?? []);
        setSelectedMarketId(chosenMarketId);
        setBankroll(state.bankroll);
        setBetType(state.betType);
        setStake(state.stake);
        setActiveBets(state.activeBets);
        setCombinedBets(state.combinedBets ?? []);
        setClosedBets(state.closedBets);
        restore({ secondsLeft: state.secondsLeft, elapsedMinutes: state.elapsedMinutes, isRunning: state.isRunning });
        setSaveStatus('Données chargées depuis MySQL');
        setLoaded(true);
      })
      .catch((error) => setSaveStatus(`Base indisponible : ${error.message}`));
  }, []);

  async function requestKickoff(method = 'GET', body, revision = '', signal) {
    const url = '/api/kickoff' + (revision ? '?revision=' + encodeURIComponent(revision) : '');
    const response = await fetch(url, {
      method, signal, cache: 'no-store',
      headers: { 'Content-Type': 'application/json', 'X-Odds-Profile': profile.id },
      body: body && JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Planification indisponible.');
    return data;
  }

  function applyKickoffSync({ sync, revision }) {
    if (!sync?.length) return;
    stateRevision.current = revision;
    kickoffOverlay.current.push(...sync);
    setActiveBets((positions) => mergeKickoffPositions(positions, sync));
    setMatches((items) => items.map((match) => mergeKickoffMarketsInMatch(match, sync)));
    setMarkets((items) => {
      const updated = mergeKickoffMarketsInMatch({ id: selectedMatchId, markets: items }, sync).markets;
      marketsRef.current = updated;
      return updated;
    });
    setMarketCatalog((catalog) => appendNewItems(catalog, sync.flatMap((transition) => transition.catalog)));
    const count = sync.reduce((total, { positions }) => total + positions.length, 0);
    if (count) setBetNotice(count === 1 ? 'Position dry-run ouverte au coup d’envoi.' : `${count} positions dry-run ouvertes au coup d’envoi.`);
  }

  useEffect(() => {
    if (!loaded || !localKickoffs) return;
    const controller = new AbortController();
    let timer;
    function poll() {
      const step = saveQueue.current.then(async () => {
        if (controller.signal.aborted) return;
        try {
          const result = await requestKickoff('GET', undefined, stateRevision.current, controller.signal);
          if (!controller.signal.aborted) {
            setKickoffConnected(true);
            setKickoffPlans(result.plans);
            applyKickoffSync(result);
          }
        } catch {
          if (!controller.signal.aborted) setKickoffConnected(false);
        }
      });
      saveQueue.current = step;
      void step.finally(() => {
        if (!controller.signal.aborted) timer = window.setTimeout(poll, 2000);
      });
    }
    poll();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [loaded, localKickoffs, profile.id, selectedMatchId]);

  async function changeKickoffPlans(method, body) {
    const result = await requestKickoff(method, body);
    setKickoffPlans(result.plans);
    return result;
  }

  // Save periodic clock progress every 30 seconds and use the latest tick in other saves.
  const clockCheckpoint = Math.floor((elapsedMinutes * 60 + 0.000001) / 30);
  const clockState = useRef();
  useEffect(() => {
    clockState.current = { elapsedMinutes, secondsLeft };
  }, [elapsedMinutes, secondsLeft]);

  useEffect(() => () => window.clearTimeout(saveTimeout.current), []);

  useEffect(() => {
    if (!loaded || saveConflict.current) return;
    setSaveStatus('Modifications en cours de sauvegarde…');
    const enqueueSave = () => {
      if (saveQueued.current) return;
      saveQueued.current = true;
      saveQueue.current = saveQueue.current.then(() => {
        saveQueued.current = false;
        return latestSave.current();
      });
    };
    latestSave.current = save;
    if (kickoffOverlay.current.every(({ positions }) =>
      positions.every(({ id }) => activeBets.some((position) => position.id === id)))) {
      kickoffOverlay.current = [];
    }
    if (saveImmediately.current) {
      saveImmediately.current = false;
      window.clearTimeout(saveTimeout.current);
      saveTimeout.current = undefined;
      enqueueSave();
    } else if (saveTimeout.current === undefined) {
      saveTimeout.current = window.setTimeout(() => {
        saveTimeout.current = undefined;
        enqueueSave();
      }, 900);
    }
    async function save() {
      if (saveConflict.current) return false;
      const catalogChanges = [...pendingMarketChanges.current.values()];
      const catalogDeletions = [...pendingCatalogDeletions.current.values()];
      try {
        const submit = () => {
          const sync = kickoffOverlay.current;
          return fetch('/api/state', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'X-Odds-Profile': profile.id },
            body: JSON.stringify({
              revision: stateRevision.current, bankroll,
              markets: mergeKickoffMarketsInMatch({ id: selectedMatchId, markets }, sync).markets,
              selectedMarketId, matches: matches.map((match) => mergeKickoffMarketsInMatch(match, sync)), selectedMatchId,
              odds: backOdds, backOdds, layOdds, market, ...clockState.current, isRunning, betType, entryOdds, stake,
              teams: [homeTeam, awayTeam], activeBets: mergeKickoffPositions(activeBets, sync),
              closedBets, combinedBets, marketCatalogChanges: catalogChanges, catalogDeletions,
            }),
          });
        };
        let response = await submit();
        if (response.status === 409 && localKickoffs) {
          const data = await requestKickoff('GET', undefined, stateRevision.current);
          if (data.sync?.length) {
            applyKickoffSync(data);
            setKickoffPlans(data.plans);
            response = await submit();
          }
        }
        if (response.status === 409) saveConflict.current = true;
        const result = await response.json();
        if (!response.ok) {
          throw new Error(result.error || 'Échec de la sauvegarde');
        }
        stateRevision.current = result.revision;
        for (const change of catalogChanges) {
          if (pendingMarketChanges.current.get(change.id) === change) pendingMarketChanges.current.delete(change.id);
        }
        for (const deletion of catalogDeletions) {
          const key = JSON.stringify([deletion.type, deletion.key]);
          if (pendingCatalogDeletions.current.get(key) === deletion) pendingCatalogDeletions.current.delete(key);
        }
        if (latestSave.current === save) setSaveStatus('Toutes les données sont enregistrées');
        return true;
      } catch (error) {
        setSaveStatus(`Erreur de sauvegarde : ${error.message}`);
        return false;
      }
    }
  }, [loaded, bankroll, marketCatalog, markets, selectedMarketId, matches, selectedMatchId, backOdds, layOdds, market, clockCheckpoint, isRunning, betType, entryOdds, stake, homeTeam, awayTeam, activeBets, closedBets, combinedBets]);

  useEffect(() => {
    if (!lastIncrease) return undefined;
    const timeout = window.setTimeout(() => setLastIncrease(false), 2000);
    return () => window.clearTimeout(timeout);
  }, [lastIncrease]);

  const marketForId = (marketId, matchId) => (matches.find((item) => item.id === matchId)?.markets ?? markets).find((item) => item.id === marketId) ?? selectedMarket;
  const closeOddsFor = (bet) => {
    if (bet.cashoutOdds != null) return bet.cashoutOdds;
    const matchId = bet.matchId ?? 'legacy-match';
    const marketId = bet.marketId ?? 'default';
    const positionMarket = matchId === selectedMatchId && marketId === selectedMarketId
      ? selectedMarket : marketForId(marketId, matchId);
    return bet.type === 'BACK' ? Number(positionMarket.layOdds) : Number(positionMarket.backOdds);
  };
  const pnlFor = (bet) => calculatePnL(bet.type, bet.entryOdds, closeOddsFor(bet), bet.stake);
  const layLiabilityInPlay = activeBets.reduce((total, bet) => total + (bet.tag !== 'dry-run' && bet.type === 'LAY' ? Number(bet.stake) * (Number(bet.entryOdds) - 1) : 0), 0);
  const combinedExposure = combinedBets.reduce((total, ticket) => total + (!ticket.closedAt && ticket.tag === 'prod' ? combinedSummary(ticket).totalStake : 0), 0);
  const availableBankroll = bankroll - layLiabilityInPlay - combinedExposure;
  const matchingLayBets = activeBets.filter((bet) => bet.type === 'LAY'
    && (bet.marketId ?? 'default') === selectedMarketId
    && (bet.matchId ?? 'legacy-match') === selectedMatchId);

  const placeBet = (tag = 'prod') => {
    if (!currentMatch) {
      setBetError('Créez un match avant d’ouvrir une position.');
      return { ok: false };
    }
    if (saveConflict.current) {
      setBetError('Sauvegarde bloquée par un conflit. Rechargez la page avant de créer une position.');
      return { ok: false };
    }
    const parsedOdds = Number(entryOdds);
    const parsedStake = Number(stake);
    setBetError('');
    setBetNotice('');
    if (!Number.isFinite(parsedOdds) || parsedOdds <= 1) {
      setBetError('Vérifiez la cote saisie.');
      return { ok: false };
    }
    if (!Number.isFinite(parsedStake) || parsedStake <= 0) {
      setBetError('Vérifiez la cote et le montant saisis.');
      return { ok: false };
    }
    const layLiability = betType === 'LAY' ? parsedStake * (parsedOdds - 1) : 0;
    if (tag !== 'dry-run' && betType === 'LAY' && layLiability > availableBankroll) {
      setBetError(`Liability de ${layLiability.toFixed(2)} € trop élevée : solde disponible ${availableBankroll.toFixed(2)} €.`);
      return { ok: false };
    }
    saveImmediately.current = true;
    const oppositeOdds = oppositeOpeningOdds(parsedOdds);
    updateSelectedMarket(betType === 'BACK' ? { layOdds: oppositeOdds } : { backOdds: oppositeOdds });
    const maxProfitCents = Math.round(maxPositionProfit(betType, parsedOdds, parsedStake) * 100);
    const targetProfit = maxProfitCents > 0 ? Math.ceil(maxProfitCents * 2 / 5) / 100 : null;
    const openedAt = new Date();
    setActiveBets((bets) => [{ id: `${openedAt.getTime()}-${Math.random()}`, type: betType, tag, targetProfit, entryOdds: parsedOdds, stake: parsedStake, marketId: selectedMarketId, categoryId: selectedMarketId, marketName: market, matchId: selectedMatchId, matchName: `${teams[0]} vs ${teams[1]}`, matchDate: currentMatch?.matchDate ?? '', matchTime: currentMatch?.matchTime ?? '', timestamp: timestamp(openedAt), openedAt: openedAt.toISOString() }, ...bets]);
    return { ok: true };
  };

  const closePosition = (bet, exitOdds = closeOddsFor(bet)) => {
    if (saveConflict.current) {
      setSaveStatus('Coupure bloquée : les données ont changé sur un autre écran. Rechargez la page.');
      return false;
    }
    saveImmediately.current = true;
    const finalPnL = calculatePnL(bet.type, bet.entryOdds, exitOdds, bet.stake);
    if (bet.tag !== 'dry-run') setBankroll((current) => Number((current + finalPnL).toFixed(2)));
    const { cashoutOdds, ...position } = bet;
    setClosedBets((bets) => [{ ...position, exitOdds, finalPnL, closedAt: new Date().toISOString() }, ...bets]);
    setActiveBets((bets) => bets.filter((item) => item.id !== bet.id));
    return true;
  };

  const ensurePositionMarket = (position) => {
    const match = matches.find((item) => item.id === position.matchId);
    const matchMarkets = match?.id === selectedMatchId ? marketsRef.current : match?.markets ?? [];
    if (!match || matchMarkets.some((item) => item.id === position.marketId) || matchMarkets.length >= 30) return;

    const next = [...matchMarkets, { ...DEFAULT_MARKET, id: position.marketId, name: position.marketName }];
    setMatches((items) => items.map((item) => item.id === match.id ? { ...item, markets: next } : item));
    if (match.id === selectedMatchId) {
      marketsRef.current = next;
      setMarkets(next);
    }
  };

  const simulationAverages = useMemo(() => Object.fromEntries(footballStrategies.map((strategy) => [
    strategy.key, footballSimulationAverages(closedBets, matches, strategy),
  ])), [closedBets, matches]);
  const applyFootballScores = (scores, enabled, today) => {
    if (saveConflict.current) return;
    const { open, settle } = footballSimulationChanges({
      scores, matches, active: activeBets, closed: closedBets, averages: simulationAverages,
      enabled, today, now: Date.now(),
    });
    for (const { position, won } of settle) closePosition(position, won ? TOTAL_WIN_EXIT_ODDS : null);

    const marketsByMatch = new Map();
    const positions = [];
    for (const { id, match, strategy } of open) {
      const { marketId, marketName, type, key } = strategy;
      const originalMarkets = match.id === selectedMatchId ? marketsRef.current : match.markets ?? [];
      const matchMarkets = marketsByMatch.get(match.id) ?? originalMarkets;
      if (!matchMarkets.some((market) => market.id === marketId)) {
        if (matchMarkets.length >= 30) continue;
        marketsByMatch.set(match.id, [...matchMarkets, { ...DEFAULT_MARKET, id: marketId, name: marketName }]);
      }
      const openedAt = new Date();
      positions.push({
        id, type, tag: 'dry-run', targetProfit: null,
        entryOdds: simulationAverages[key].entryOdds, stake: simulationAverages[key].stake,
        marketId, categoryId: marketId, marketName,
        matchId: match.id, matchName: `${match.homeTeam} vs ${match.awayTeam}`,
        matchDate: match.matchDate, matchTime: match.matchTime, timestamp: timestamp(openedAt), openedAt: openedAt.toISOString(),
      });
    }
    if (!positions.length) return;
    if (marketsByMatch.size) {
      setMatches((items) => items.map((match) => marketsByMatch.has(match.id)
        ? { ...match, markets: marketsByMatch.get(match.id) } : match));
      const selectedMarkets = marketsByMatch.get(selectedMatchId);
      if (selectedMarkets) {
        marketsRef.current = selectedMarkets;
        setMarkets(selectedMarkets);
      }
    }
    saveImmediately.current = true;
    setActiveBets((items) => [...positions.filter(({ id }) => !items.some((item) => item.id === id)), ...items]);
  };

  const editActivePosition = (bet, changes) => {
    saveImmediately.current = true;
    if (changes.marketId || changes.matchId) ensurePositionMarket({ ...bet, ...changes });
    setActiveBets((items) => items.map((item) => item.id === bet.id ? { ...item, ...changes } : item));
  };
  const editClosedPosition = (bet, changes) => {
    saveImmediately.current = true;
    const oldPnL = Number(bet.finalPnL ?? calculatePnL(bet.type, bet.entryOdds, bet.exitOdds, bet.stake));
    const updated = { ...bet, ...changes };
    const settlementChanged = updated.type !== bet.type || updated.entryOdds !== bet.entryOdds
      || updated.exitOdds !== bet.exitOdds || updated.stake !== bet.stake;
    updated.finalPnL = settlementChanged
      ? calculatePnL(updated.type, updated.entryOdds, updated.exitOdds, updated.stake)
      : oldPnL;
    const previousContribution = bet.tag === 'dry-run' ? 0 : oldPnL;
    const updatedContribution = updated.tag === 'dry-run' ? 0 : updated.finalPnL;
    setBankroll((current) => Number((current + updatedContribution - previousContribution).toFixed(2)));
    setClosedBets((items) => items.map((item) => item.id === bet.id ? updated : item));
  };
  const savePositionComment = (id, comment) => {
    if (!loaded || saveConflict.current) return 'Recharge la page avant d’enregistrer le commentaire.';
    saveImmediately.current = true;
    setClosedBets((items) => items.map((bet) => bet.id === id ? { ...bet, comment } : bet));
    return '';
  };
  const deleteActivePosition = (bet) => setActiveBets((items) => items.filter((item) => item.id !== bet.id));
  const deleteClosedPosition = (bet) => {
    const pnl = Number(bet.finalPnL ?? calculatePnL(bet.type, bet.entryOdds, bet.exitOdds, bet.stake));
    if (bet.tag !== 'dry-run') setBankroll((current) => Number((current - pnl).toFixed(2)));
    setClosedBets((items) => items.filter((item) => item.id !== bet.id));
  };

  const cashoutAtMarketQuote = (type, exitOdds) => {
    activeBets.filter((bet) => bet.type === type && (bet.marketId ?? 'default') === selectedMarketId && (bet.matchId ?? 'legacy-match') === selectedMatchId)
      .forEach((bet) => closePosition(bet, exitOdds));
  };

  const saveCatalogMarket = (id, name, sport) => {
    const existing = marketCatalog.find((item) => item.id === id);
    if (existing?.name === name && existing.sport === sport) return;
    const definition = { id: id ?? `custom-${Date.now()}-${Math.random().toString(36).slice(2)}`, name, sport };
    pendingMarketChanges.current.set(definition.id, definition);
    saveImmediately.current = true;
    setMarketCatalog((items) => existing
      ? items.map((item) => item.id === id ? definition : item)
      : [...items, definition]);
    if (!existing) return;

    const rename = (items) => items.map((item) => item.id === id && item.name === existing.name ? { ...item, name } : item);
    const next = rename(marketsRef.current);
    marketsRef.current = next;
    setMarkets(next);
    setMatches((items) => items.map((match) => ({ ...match, markets: rename(match.markets ?? []) })));
  };

  const deletionPlan = (type, key) => {
    const removedMatches = matches.filter((match) => type === 'match' ? match.id === key
      : type === 'team' && (match.homeTeam === key || match.awayTeam === key));
    const removedIds = new Set(removedMatches.map((match) => match.id));
    const affectsPosition = (bet) => removedIds.has(bet.matchId ?? 'legacy-match')
      || (type === 'market' && (bet.marketId ?? 'default') === key);
    const remainingMatches = matches.filter((match) => !removedIds.has(match.id)).map((match) => ({
      ...match,
      markets: (match.id === selectedMatchId ? markets : match.markets ?? [])
        .filter((item) => type !== 'market' || item.id !== key),
    }));
    const selectableMatches = remainingMatches.filter((match) => match.markets.length);
    const nextMatch = selectableMatches.find((match) => match.id === selectedMatchId) ?? selectableMatches[0];
    const removedClosed = closedBets.filter(affectsPosition);
    const settledTotal = removedClosed.filter((bet) => bet.tag !== 'dry-run').reduce((sum, bet) =>
      sum + (bet.finalPnL ?? calculatePnL(bet.type, bet.entryOdds, bet.exitOdds, bet.stake)), 0);
    return {
      removedMatches: removedMatches.length,
      removedActive: activeBets.filter(affectsPosition).length,
      removedClosed: removedClosed.length,
      bankrollAdjustment: Number((-settledTotal).toFixed(2)),
      remainingMatches, nextMatch, affectsPosition,
    };
  };

  const deleteBackOfficeItem = (type, key) => {
    const { nextMatch, remainingMatches, affectsPosition, bankrollAdjustment } = deletionPlan(type, key);
    if (!nextMatch) return;
    const nextMarket = nextMatch.markets.find((item) => item.id === selectedMarketId) ?? nextMatch.markets[0];
    if (type !== 'match') pendingCatalogDeletions.current.set(JSON.stringify([type, key]), { type, key });
    if (type === 'market') {
      pendingMarketChanges.current.delete(key);
      setMarketCatalog((items) => items.filter((item) => item.id !== key));
    }
    if (type === 'team') {
      setTeamCatalog((items) => items.filter((item) => item.name !== key));
    }
    setMatches(remainingMatches);
    marketsRef.current = nextMatch.markets;
    setMarkets(nextMatch.markets);
    setSelectedMatchId(nextMatch.id);
    setSelectedMarketId(nextMarket.id);
    setActiveBets((items) => items.filter((bet) => !affectsPosition(bet)));
    setClosedBets((items) => items.filter((bet) => !affectsPosition(bet)));
    setBankroll((current) => Number((current + bankrollAdjustment).toFixed(2)));
    saveImmediately.current = true;
  };

  const addParticipant = async (name) => {
    const key = participantNameKey(name);
    if (participants.some((item) => participantNameKey(item) === key)) return 'Ce participant existe déjà.';

    try {
      const response = await fetch('/api/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Odds-Profile': profile.id },
        body: JSON.stringify({ name }),
      });
      const participant = await response.json();
      if (!response.ok) return participant.error || 'Création du participant impossible.';
      setTeamCatalog((items) => [...items, participant]);
      return '';
    } catch {
      return 'Création du participant impossible. Réessaie.';
    }
  };

  const saveCurrentMatch = (changes) => setMatches((items) => items.map((item) => item.id === selectedMatchId ? { ...item, ...changes } : item));
  const buildMatch = (details) => {
    const id = details.sourceEventId ? `fixture-${details.sourceEventId}` : `match-${Date.now()}`;
    const newMarkets = [defaultMarketForSport(details.sport ?? 'football')];
    return {
      id,
      homeTeam: details.homeTeam ?? 'Équipe domicile',
      awayTeam: details.awayTeam ?? 'Équipe extérieure',
      matchDate: details.matchDate ?? '',
      matchTime: details.matchTime ?? '',
      sport: details.sport ?? 'football',
      markets: newMarkets,
    };
  };
  const activateNewMatch = ({ id, markets: newMarkets }) => {
    setMatchConfiguration('open');
    setSelectedMatchId(id);
    setMarkets(newMarkets);
    marketsRef.current = newMarkets;
    setSelectedMarketId(newMarkets[0]?.id ?? 'default');
  };
  const createMatch = (details = {}) => {
    if (saveConflict.current) return;
    const next = buildMatch(details);
    saveImmediately.current = true;
    setMatches((items) => [next, ...items]);
    activateNewMatch(next);
  };

  const saveCombinedBet = (draft, id) => {
    if (!loaded || saveConflict.current) return 'Attendez le chargement ou rechargez la page en cas de conflit.';
    const previous = id ? combinedBets.find((item) => item.id === id) : null;
    if (id && (!previous || previous.closedAt)) return 'Ce ticket est déjà réglé ou indisponible.';
    const ticket = {
      ...previous,
      ...draft,
      id: previous?.id ?? crypto.randomUUID(),
      createdAt: previous?.createdAt ?? new Date().toISOString(),
    };
    try { validateCombinedTickets([ticket]); } catch (error) { return error.message; }
    const now = new Date();
    for (const { matchId } of ticket.selections) {
      if (previous?.selections.some((selection) => selection.matchId === matchId)) continue;
      const match = matches.find((item) => item.id === matchId);
      if (!match) return 'Un match a été supprimé. Revérifiez vos sélections.';
      if (!matchAvailableForCombinedBets(match, now)) return 'Retirez les matchs déjà commencés ou sans horaire.';
    }
    const previousStake = previous?.tag === 'prod' ? combinedSummary(previous).totalStake : 0;
    if (ticket.tag === 'prod' && combinedSummary(ticket).totalStake > availableBankroll + previousStake) {
      return 'Bankroll disponible insuffisante pour cette mise totale.';
    }
    saveImmediately.current = true;
    setCombinedBets((items) => previous
      ? items.map((item) => item.id === id ? ticket : item)
      : [ticket, ...items]);
    return '';
  };

  const settleCombinedBet = (id, results) => {
    if (saveConflict.current) return 'Rechargez la page avant de régler le ticket.';
    const ticket = combinedBets.find((item) => item.id === id);
    if (!ticket || ticket.closedAt) return 'Ce ticket est déjà réglé ou indisponible.';
    const settled = { ...ticket, closedAt: new Date().toISOString(), selections: ticket.selections.map((selection) => ({ ...selection, result: results[selection.matchId] })) };
    try { validateCombinedTickets([settled]); } catch (error) { return error.message; }
    saveImmediately.current = true;
    const profit = combinedSummary(settled).profit;
    if (ticket.tag === 'prod') setBankroll((value) => Number((value + profit).toFixed(2)));
    setCombinedBets((items) => items.map((item) => item.id === id ? settled : item));
    return '';
  };

  const createAutomaticBets = ({ matchIds, marketId, type, odds, stake: amount }) => {
    if (saveConflict.current) return 'Rechargez la page pour récupérer les dernières données.';
    const chosen = matches.filter((match) => matchIds.includes(match.id));
    if (chosen.length < 2 || chosen.some((match) => match.sport && match.sport !== 'football')) return 'Choisissez au moins deux matchs de football.';
    if (chosen.some((match) => !matchAvailableForAutomaticBets(match))) return 'Un match sélectionné est hors de la journée ou a commencé depuis au moins deux heures. Revérifiez la sélection.';
    if (!Number.isFinite(odds) || odds < 1.01 || !Number.isFinite(amount) || amount < 0.01) return 'Vérifiez la cote et la mise.';
    const definition = footballMarketOptions(marketCatalog, matches).find(({ id }) => id === marketId);
    if (!definition || !['BACK', 'LAY'].includes(type)) return 'Marché ou type invalide.';
    if (chosen.some((match) => !match.markets?.some(({ id }) => id === marketId) && (match.markets?.length ?? 0) >= 30)) return 'Un match a déjà atteint la limite de 30 marchés.';
    const name = definition.name;
    const nextMatches = matches.map((match) => {
      if (!matchIds.includes(match.id) || match.markets?.some(({ id }) => id === marketId)) return match;
      return { ...match, markets: [...(match.markets ?? []), { id: marketId, name, backOdds: odds, layOdds: odds }] };
    });
    const openedAt = new Date();
    const positions = chosen.map((match) => ({
      id: crypto.randomUUID(), type, tag: 'dry-run',
      targetProfit: Math.ceil(maxPositionProfit(type, odds, amount) * 40) / 100,
      entryOdds: odds, stake: amount, marketId, categoryId: marketId, marketName: name,
      matchId: match.id, matchName: `${match.homeTeam} vs ${match.awayTeam}`,
      matchDate: match.matchDate ?? '', matchTime: match.matchTime ?? '', timestamp: timestamp(openedAt), openedAt: openedAt.toISOString(),
    }));
    saveImmediately.current = true;
    setMatches(nextMatches);
    const currentMarkets = nextMatches.find(({ id }) => id === selectedMatchId)?.markets;
    if (currentMarkets) {
      marketsRef.current = currentMarkets;
      setMarkets(currentMarkets);
    }
    setMarketCatalog((items) => items.some(({ id }) => id === marketId) ? items : [...items, { id: marketId, name }]);
    setActiveBets((items) => [...positions, ...items]);
    setPositionsMatchId(null);
    return '';
  };

  const selectMatch = (id, preferredMarketId = selectedMarketId, position) => {
    const nextMatch = matches.find((item) => item.id === id);
    if (!nextMatch) return;
    setMatchConfiguration('open');
    let nextMarkets = marketsForMatch(nextMatch, [DEFAULT_MARKET]);
    const compatibleMarkets = nextMarkets.filter((item) => marketFitsSport(item.id, nextMatch.sport));
    const nextMarket = compatibleMarkets.find((item) => item.id === preferredMarketId)
      ?? compatibleMarkets.find((item) => item.id === selectedMarketId)
      ?? compatibleMarkets[0];
    if (position?.cashoutOdds != null && nextMarket.id === preferredMarketId && !saveConflict.current) {
      const side = position.type === 'BACK' ? 'layOdds' : 'backOdds';
      nextMarkets = nextMarkets.map((item) => item.id === nextMarket.id
        ? { ...item, [side]: position.cashoutOdds } : item);
      saveImmediately.current = true;
    }
    setMatches((items) => items.map((item) => item.id === id ? { ...item, markets: nextMarkets } : item));
    setSelectedMatchId(id);
    setMarkets(nextMarkets);
    marketsRef.current = nextMarkets;
    setSelectedMarketId(nextMarket.id);
  };

  const chooseDailyMatches = (fixtures, { activate = true } = {}) => {
    if (saveConflict.current) return false;
    const additions = [];
    const chosen = fixtures.map((fixture) => {
      const existing = [...matches, ...additions].find((match) => match.id === fixture.id || (
        match.matchDate === fixture.matchDate && match.sport === fixture.sport
        && participantNameKey(match.homeTeam) === participantNameKey(fixture.homeTeam)
        && participantNameKey(match.awayTeam) === participantNameKey(fixture.awayTeam)));
      if (existing) return existing;
      const next = buildMatch(fixture);
      additions.push(next);
      return next;
    });
    if (additions.length) {
      saveImmediately.current = true;
      setMatches((items) => [...additions, ...items]);
    }
    const [first] = chosen;
    if (activate && first) {
      if (additions.includes(first)) activateNewMatch(first);
      else selectMatch(first.id);
    }
    return chosen.map(({ id }) => id);
  };

  const resetMatch = () => {
    setBackOdds(1.25);
    setLayOdds(1.26);
    resetTimer();
  };

  const reopenPosition = (bet) => {
    const { closedAt, exitOdds, finalPnL, ...position } = bet;
    const pnl = finalPnL ?? calculatePnL(bet.type, bet.entryOdds, exitOdds, bet.stake);
    saveImmediately.current = true;
    if (bet.tag !== 'dry-run') setBankroll((current) => Number((current - pnl).toFixed(2)));
    setClosedBets((items) => items.filter((item) => item.id !== position.id));
    ensurePositionMarket(position);
    setActiveBets((items) => [position, ...items]);
    setHistoryOpen(false);
  };

  const clearHistory = () => {
    saveImmediately.current = true;
    setClosedBets([]);
  };

  const showActivePositions = () => {
    activePositionsDialog.current.showModal();
    setActivePositionsOpen(true);
  };

  const selectPositionMatch = (bet) => selectMatch(bet.matchId ?? 'legacy-match', bet.marketId ?? 'default', bet);
  const activePositionProps = {
    bets: activeBets, matches, marketCatalog, getExitOdds: closeOddsFor,
    onClose: closePosition, pnlFor, onEdit: editActivePosition, onDelete: deleteActivePosition,
    onSelectPosition: selectPositionMatch,
    onSetCashout(id, cashoutOdds) {
      if (saveConflict.current) return false;
      saveImmediately.current = true;
      setActiveBets((bets) => bets.map((bet) => bet.id === id ? { ...bet, cashoutOdds } : bet));
      return true;
    },
    onSetTarget(id, targetProfit) {
      if (saveConflict.current) return;
      saveImmediately.current = true;
      setActiveBets((bets) => bets.map((bet) => bet.id === id ? { ...bet, targetProfit } : bet));
    },
  };

  if (!loaded) return <div className="min-h-screen grid place-items-center text-sm text-slate-400">Chargement du simulateur et de la base de données…</div>;

  return <div className="pb-12">
    {confirmExit && (
      <dialog
        ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal(); }}
        onClose={() => setConfirmExit(false)}
        aria-labelledby="exit-title"
        className="m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 backdrop:bg-black/60"
      >
        <h2 id="exit-title" className="text-base font-semibold">Quitter OddsBoost ?</h2>
        <form method="dialog" className="mt-5 flex justify-end gap-2">
          <button autoFocus className="rounded-lg px-3 py-2 text-sm hover:bg-slate-800">Rester</button>
          <button type="button" onClick={leaveApp} className="rounded-lg bg-indigo-600 px-3 py-2 text-sm font-semibold">Quitter</button>
        </form>
      </dialog>
    )}
    <Header onLogout={onLogout} logoutPending={logoutPending} bankroll={availableBankroll} isRunning={isRunning} secondsLeft={secondsLeft} onOpenBackOffice={() => setBackOfficeTab('matches')}
      onOpenHistory={() => setHistoryOpen(true)}
      onShowActivePositions={showActivePositions}
      onShowTodayMatches={() => {
        const section = document.getElementById('today-matches');
        section?.focus({ preventScroll: true });
        section?.scrollIntoView({ block: 'start' });
      }}
    />
    <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-6"><p role="status" aria-live="polite" className="mb-3 text-right text-[11px] text-slate-500">{saveStatus}</p><div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="contents lg:sticky lg:top-6 lg:col-span-6 lg:col-start-7 lg:row-start-1 lg:flex lg:max-h-[calc(100dvh_-_3rem)] lg:flex-col lg:gap-6 lg:self-start">
        <TodayMatches matches={matches} selectedMatchId={positionsMatchId} loaded={loaded}
          onImport={(fixtures) => chooseDailyMatches(fixtures, { activate: false })} onSelectMatch={(id) => {
          selectMatch(id);
          setPositionsMatchId(id);
          if (!window.matchMedia('(min-width: 1024px)').matches) {
            const settings = document.getElementById('selected-match-settings');
            settings?.focus({ preventScroll: true });
            settings?.scrollIntoView({ block: 'start' });
          }
        }} />
        <div className="order-3 flex flex-col gap-6 lg:min-h-0">
          <ActiveBets {...activePositionProps}
            filteredMatch={matches.find((match) => match.id === positionsMatchId)}
            onClearMatchFilter={() => setPositionsMatchId(null)}
            onOpenAll={showActivePositions}
            promptForTarget={!activePositionsOpen}
            onCloseAll={(positions) => positions.forEach((bet) => closePosition(bet))} />
          <button type="button" onClick={() => setHistoryOpen(true)} className="w-full shrink-0 flex items-center justify-between rounded-2xl border border-slate-800 bg-slate-900 px-5 py-4 text-left text-sm font-semibold text-slate-200 shadow-xl transition hover:border-emerald-500/40 hover:bg-slate-800/80">
            <span className="flex items-center gap-2"><History className="h-5 w-5 text-emerald-400" />Consulter l’historique</span>
            <span className="rounded-full bg-slate-800 px-2.5 py-1 text-xs text-slate-400">{closedBets.length}</span>
          </button>
        </div>
      </div>
      <div id="selected-match-settings" tabIndex={-1} className="order-2 space-y-6 scroll-mt-32 lg:col-span-6 lg:col-start-1 lg:row-start-1">
        {matchConfiguration !== 'hidden' && <button type="button" aria-controls="match-configuration"
          aria-expanded={matchConfiguration === 'open'} onClick={() => setMatchConfiguration(matchConfiguration === 'open' ? 'collapsed' : 'open')}
          className="w-full rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-left text-sm font-semibold text-slate-200 lg:hidden">
          {matchConfiguration === 'open' ? 'Replier le panneau du match' : 'Afficher le panneau du match'}
        </button>}
        <MatchCard configurationOpen={matchConfiguration === 'open'} participants={participants} onAddParticipant={addParticipant} onManageParticipants={() => setBackOfficeTab('teams')} marketCatalog={availableMarketCatalog} backOdds={backOdds} layOdds={layOdds} setBackOdds={setBackOdds} setLayOdds={setLayOdds} market={market} setMarket={setMarket} markets={availableMarkets} selectedMarketId={selectedMarketId} onSelectMarket={setSelectedMarketId} onAddMarket={addMarkets} secondsLeft={secondsLeft} isRunning={isRunning} elapsedMinutes={elapsedMinutes} lastIncrease={lastIncrease} teams={teams} matches={matches} currentMatch={currentMatch} selectedMatchId={selectedMatchId} onSelectMatch={selectMatch} onCreateMatch={createMatch} onChooseDailyMatches={chooseDailyMatches} onSaveMatch={saveCurrentMatch} onToggle={() => setIsRunning((running) => !running)} onFastForward={fastForward} onReset={resetMatch} activeBackCount={activeBets.filter((bet) => bet.type === 'BACK' && (bet.marketId ?? 'default') === selectedMarketId && (bet.matchId ?? 'legacy-match') === selectedMatchId).length} onCashoutAt={cashoutAtMarketQuote}>
          <BetForm betType={betType} setBetType={setBetType} entryOdds={entryOdds} stake={stake} setStake={setStake} error={betError} notice={betNotice} matchName={`${teams[0]} vs ${teams[1]}`} marketName={market} onPlace={placeBet} />
        </MatchCard>
        <CombinedBets matches={matches} catalog={marketCatalog} tickets={combinedBets} onSave={saveCombinedBet} onSettle={settleCombinedBet} />
        <FootballSimulations ready={loaded} averages={simulationAverages} active={activeBets} onScores={applyFootballScores} />
        <AutomaticBets markets={footballMarketOptions(marketCatalog, matches)} matches={matches} defaultOdds={entryOdds} defaultStake={stake} onCreate={createAutomaticBets}
          localKickoffs={localKickoffs} watching={localKickoffs && profile.id === 'main' && kickoffConnected} plans={kickoffPlans}
          onSchedule={(body) => changeKickoffPlans('POST', body)}
          onCancel={(id) => changeKickoffPlans('DELETE', { id })} />
      </div>
    </div></main>
    <dialog
      ref={activePositionsDialog}
      onClose={(event) => {
        if (event.target === event.currentTarget) setActivePositionsOpen(false);
      }}
      aria-labelledby="active-positions-dialog-title"
      className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none overflow-y-auto overscroll-contain border-0 bg-slate-950 p-0 text-slate-100"
    >
      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-slate-800 bg-slate-950 px-4 py-3 sm:px-6">
        <h2 id="active-positions-dialog-title" className="text-lg font-semibold">Toutes les positions actives</h2>
        <form method="dialog">
          <button type="submit" className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800">
            Fermer
          </button>
        </form>
      </header>
      {activePositionsOpen && <ActiveBets {...activePositionProps} inDialog
        onSelectPosition={(bet) => {
          selectPositionMatch(bet);
          activePositionsDialog.current.close();
          requestAnimationFrame(() => {
            const section = document.getElementById('selected-match-settings');
            section?.focus({ preventScroll: true });
            section?.scrollIntoView({ block: 'start' });
          });
        }} />}
    </dialog>
    {historyOpen && <div className="fixed inset-0 z-50 bg-slate-950">
      <div role="dialog" aria-modal="true" aria-labelledby="history-modal-title" className="h-full w-full overflow-y-auto bg-slate-950 p-4 sm:p-8">
        <div className="sticky top-0 z-10 mb-4 flex items-center justify-between border-b border-slate-800 bg-slate-950/95 pb-3 backdrop-blur"><h2 id="history-modal-title" className="text-lg font-semibold text-slate-100">Historique des positions</h2><button type="button" onClick={() => setHistoryOpen(false)} aria-label="Fermer l’historique" className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-800 hover:text-white"><X className="h-5 w-5" /></button></div>
        <BetHistory bets={closedBets} matches={matches} marketCatalog={marketCatalog} onClear={clearHistory} onEdit={editClosedPosition} onDelete={deleteClosedPosition} onReopen={reopenPosition} onComment={savePositionComment} />
      </div>
    </div>}
    {backOfficeTab && (
      <BackOffice
        profile={profile}
        profiles={profiles}
        onCreateProfile={onCreateProfile}
        onSwitchProfile={async (id) => {
      window.clearTimeout(saveTimeout.current);
      saveTimeout.current = undefined;
      await saveQueue.current;
      if (saveConflict.current || (latestSave.current && !(await latestSave.current()))) return false;
      onSwitchProfile(id);
      return true;
    }}
        matches={matches}
        marketCatalog={marketCatalog}
        onSaveMarket={saveCatalogMarket}
        initialTab={backOfficeTab}
        participants={participants}
        onAddParticipant={addParticipant}
        onCreateMatch={createMatch}
        getDeletionPlan={deletionPlan}
        onDeleteItem={deleteBackOfficeItem}
        saveStatus={saveStatus}
        onUpdateMatches={(updated) => setMatches(updated)}
        bankroll={bankroll}
        onUpdateBankroll={(val) => setBankroll(val)}
        onClose={() => setBackOfficeTab(null)}
      />
    )}
  </div>;
}
