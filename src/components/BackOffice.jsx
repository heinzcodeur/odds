import { marketCategory, presetMarketSport } from '../utils/marketSports.js';
import ProfileMenu from './ProfileMenu.jsx';
import MatchPositions from './MatchPositions.jsx';
import { participantsForSport } from '../utils/betTeams.js';
import React, { useEffect, useState } from 'react';
import { X, Trash2, Pencil, Save, Plus, Database, Users, Calendar, Layers, Settings, BarChart3 } from 'lucide-react';
import { MATCH_SPORTS, defaultMatchSchedule, formatMatchDate } from '../utils/betting.js';
import ParticipantSelect from './ParticipantSelect.jsx';
import SportFilter from './SportFilter.jsx';
import SportSelect from './SportSelect.jsx';

function FootballCompetitionSettings() {
  const [saved, setSaved] = useState(null);
  const [competitions, setCompetitions] = useState([]);
  const [available, setAvailable] = useState([]);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const endpoint = '/api/fixtures/today?view=competitions';

  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { signal: controller.signal }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Liste indisponible.');
      setSaved(data.competitions);
      setCompetitions(data.competitions);
      setAvailable(data.available);
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message);
    });
    return () => controller.abort();
  }, []);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ competitions }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Enregistrement impossible.');
      setSaved(data.competitions);
      setCompetitions(data.competitions);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSaving(false);
    }
  };

  return <section className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
    <h4 className="text-sm font-semibold text-slate-200">Compétitions de football</h4>
    <p className="text-xs text-slate-400">Seules ces compétitions sont proposées dans Nouveau match → Football.</p>
    {saved && <>
      <ul className="space-y-1">
        {competitions.map((competition) => <li key={competition} className="flex items-center justify-between gap-2 text-sm text-slate-200">
          <span>{competition}</span>
          <button type="button" disabled={saving} aria-label={`Retirer ${competition}`}
            onClick={() => setCompetitions((items) => items.filter((item) => item !== competition))}
            className="rounded px-2 py-1 text-xs text-rose-300 hover:bg-rose-500/10">Retirer</button>
        </li>)}
      </ul>
      {competitions.length === 0 && <p className="text-xs text-slate-400">Aucune compétition sélectionnée.</p>}
      <form className="flex flex-wrap gap-2" onSubmit={(event) => {
        event.preventDefault();
        const competition = name.trim();
        if (!competition || competitions.some((item) => item.toLowerCase() === competition.toLowerCase())) return;
        setCompetitions((items) => [...items, competition]);
        setName('');
      }}>
        <input aria-label="Nom de la compétition ESPN" placeholder="Nom de la compétition ESPN" list="espn-competitions"
          value={name} maxLength={120} onChange={(event) => setName(event.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100" />
        <datalist id="espn-competitions">{available.map((item) => <option key={item} value={item} />)}</datalist>
        <button type="submit" disabled={saving || !name.trim()} className="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 disabled:opacity-40">Ajouter</button>
      </form>
      <button type="button" onClick={save} disabled={saving || saved === competitions}
        className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">
        {saving ? 'Enregistrement…' : 'Enregistrer le filtre'}
      </button>
    </>}
    {!saved && !error && <p className="text-xs text-slate-400">Chargement des compétitions…</p>}
    {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
  </section>;
}

export default function BackOffice({ profile, profiles, onCreateProfile, onSwitchProfile, matches, activeBets, closedBets, getExitOdds, pnlFor, onUpdateMatches, marketCatalog, onSaveMarket, initialTab, participants, onAddParticipant, onCreateMatch, getDeletionPlan, onDeleteItem, saveStatus, bankroll, onUpdateBankroll, onClose }) {
  const [activeTab, setActiveTab] = useState(initialTab);
  const [statisticsProfileFilter, setStatisticsProfileFilter] = useState('all');
  const [statisticsSportFilter, setStatisticsSportFilter] = useState('all');
  const [statisticsSort, setStatisticsSort] = useState('positions');
  const [marketStatistics, setMarketStatistics] = useState(null);
  const [marketStatisticsLoading, setMarketStatisticsLoading] = useState(false);
  const [marketStatisticsError, setMarketStatisticsError] = useState('');
  useEffect(() => {
    if (activeTab !== 'statistics') return undefined;
    const controller = new AbortController();
    setMarketStatisticsLoading(true);
    setMarketStatisticsError('');
    const params = new URLSearchParams({ profile: statisticsProfileFilter, sport: statisticsSportFilter });
    fetch(`/api/statistics/markets?${params}`, { signal: controller.signal }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Chargement des statistiques impossible.');
      setMarketStatistics(data);
    }).catch((error) => {
      if (!controller.signal.aborted) setMarketStatisticsError(error.message);
    }).finally(() => {
      if (!controller.signal.aborted) setMarketStatisticsLoading(false);
    });
    return () => controller.abort();
  }, [activeTab, statisticsProfileFilter, statisticsSportFilter]);
  const [positionsMatchId, setPositionsMatchId] = useState(null);
  const positionsMatch = matches.find(({ id }) => id === positionsMatchId);
  const [editingMatchId, setEditingMatchId] = useState(null);
  const [matchDraft, setMatchDraft] = useState(null);
  const [matchSportFilter, setMatchSportFilter] = useState('all');
  const [matchPositionFilter, setMatchPositionFilter] = useState('all');
  const positionCounts = new Map();
  for (const bet of [...activeBets, ...closedBets]) {
    const matchId = bet.matchId ?? 'legacy-match';
    positionCounts.set(matchId, (positionCounts.get(matchId) ?? 0) + 1);
  }
  const sortedMatches = [...matches].sort((a, b) =>
    (b.matchDate ?? '').localeCompare(a.matchDate ?? '')
      || (b.matchTime ?? '').localeCompare(a.matchTime ?? ''));
  const filteredMatches = sortedMatches
    .map((match) => ({ match, positionCount: positionCounts.get(match.id) ?? 0 }))
    .filter(({ match, positionCount }) => {
      const sport = Object.hasOwn(MATCH_SPORTS, match.sport) ? match.sport : 'unknown';
      if (matchSportFilter !== 'all' && matchSportFilter !== sport) return false;
      if (matchPositionFilter === 'all') return true;
      return matchPositionFilter === 'with' ? positionCount > 0 : positionCount === 0;
    });
  const matchRows = editingMatchId === 'new'
    ? [{ match: matchDraft, positionCount: 0 }, ...filteredMatches]
    : filteredMatches;

  const [marketDraft, setMarketDraft] = useState(null);
  const [marketFilter, setMarketFilter] = useState('all');
  const marketCategories = { ...MATCH_SPORTS, '': 'À classer' };
  const marketsByCategory = Object.fromEntries(Object.keys(marketCategories).map((category) => [category, []]));
  for (const item of marketCatalog) marketsByCategory[marketCategory(item, matches)].push(item);
  const sortedMarketAverages = [...(marketStatistics?.markets ?? [])].sort((a, b) =>
    statisticsSort === 'positions'
      ? b.count - a.count || a.name.localeCompare(b.name, 'fr')
      : a.name.localeCompare(b.name, 'fr'));
  const [pendingDelete, setPendingDelete] = useState(null);
  const impact = pendingDelete && getDeletionPlan(pendingDelete.type, pendingDelete.key);

  const saveMarket = (event) => {
    event.preventDefault();
    const name = marketDraft.name.trim();
    if (!name) return;
    onSaveMarket(marketDraft.id, name, marketDraft.sport || null);
    if (marketFilter !== 'all') setMarketFilter(marketDraft.sport);
    setMarketDraft(null);
  };

  const [newParticipant, setNewParticipant] = useState('');
  const [participantError, setParticipantError] = useState('');
  const [creatingParticipant, setCreatingParticipant] = useState(false);
  const createParticipant = async (event) => {
    event.preventDefault();
    const name = newParticipant.trim();
    if (!name) return;
    setCreatingParticipant(true);
    const error = await onAddParticipant(name);
    setCreatingParticipant(false);
    setParticipantError(error);
    if (!error) setNewParticipant('');
  };

  const [editingTeam, setEditingTeam] = useState(null);
  const [teamDraft, setTeamDraft] = useState('');

  const [bankrollDraft, setBankrollDraft] = useState(String(bankroll));

  const startEditMatch = (match) => {
    setEditingMatchId(match.id);
    setMatchDraft({ ...match });
  };

  const saveMatchEdit = () => {
    if ((editingMatchId === 'new' && !matchDraft.sport) || !participants.includes(matchDraft.homeTeam) || !participants.includes(matchDraft.awayTeam)
      || matchDraft.homeTeam === matchDraft.awayTeam) return;
    if (editingMatchId === 'new') onCreateMatch(matchDraft);
    else onUpdateMatches(matches.map(m => m.id === editingMatchId ? matchDraft : m));
    setEditingMatchId(null);
    setMatchDraft(null);
  };

  const handleRenameTeam = (oldName, newName) => {
    if (!newName.trim() || oldName === newName) {
      setEditingTeam(null);
      return;
    }
    const updatedMatches = matches.map(m => ({
      ...m,
      homeTeam: m.homeTeam === oldName ? newName : m.homeTeam,
      awayTeam: m.awayTeam === oldName ? newName : m.awayTeam
    }));
    onUpdateMatches(updatedMatches);
    setEditingTeam(null);
  };

  const saveBankroll = () => {
    const val = Number(bankrollDraft);
    if (Number.isFinite(val)) {
      onUpdateBankroll(val);
      alert('Capital mis à jour !');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950 flex flex-col">
      <header className="border-b border-slate-800 bg-slate-900/95 p-4 flex items-center justify-between sticky top-0 z-10 backdrop-blur">
        <div className="flex items-center gap-3">
          <div className="bg-emerald-500/20 p-2 rounded-lg">
            <Database className="h-5 w-5 text-emerald-400" />
          </div>
          <h2 className="text-xl font-bold text-slate-100">Back Office - Administration</h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white transition"
        >
          <X className="h-6 w-6" />
        </button>
      </header>

      <div className="flex-1 overflow-hidden flex flex-col">
        <nav className="flex flex-wrap border-b border-slate-800 bg-slate-900 px-4">
          <button
            onClick={() => setActiveTab('matches')}
            className={`px-4 py-3 text-sm font-semibold transition-colors border-b-2 ${
              activeTab === 'matches' ? 'border-emerald-500 text-emerald-400' : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Calendar className="inline-block h-4 w-4 mr-2" />
            Gestion des Matchs
          </button>
          <button
            onClick={() => setActiveTab('teams')}
            className={`px-4 py-3 text-sm font-semibold transition-colors border-b-2 ${
              activeTab === 'teams' ? 'border-emerald-500 text-emerald-400' : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Users className="inline-block h-4 w-4 mr-2" />
            Équipes et joueurs
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('markets')}
            className={`px-4 py-3 text-sm font-semibold border-b-2 ${activeTab === 'markets' ? 'border-emerald-500 text-emerald-400' : 'border-transparent text-slate-400 hover:text-slate-200'}`}
          >
            <Layers className="mr-2 inline-block h-4 w-4" />
            Marchés
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('statistics')}
            className={`px-4 py-3 text-sm font-semibold border-b-2 ${activeTab === 'statistics' ? 'border-emerald-500 text-emerald-400' : 'border-transparent text-slate-400 hover:text-slate-200'}`}
          >
            <BarChart3 className="mr-2 inline-block h-4 w-4" />
            Statistiques
          </button>
          <button
            onClick={() => setActiveTab('settings')}
            className={`px-4 py-3 text-sm font-semibold transition-colors border-b-2 ${
              activeTab === 'settings' ? 'border-emerald-500 text-emerald-400' : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Settings className="inline-block h-4 w-4 mr-2" />
            Configuration
          </button>
          <button type="button" onClick={() => setActiveTab('profiles')}
            className={`px-4 py-3 text-sm font-semibold border-b-2 ${activeTab === 'profiles' ? 'border-emerald-500 text-emerald-400' : 'border-transparent text-slate-400 hover:text-slate-200'}`}>
            <Users className="mr-2 inline-block h-4 w-4" />Profils
          </button>
        </nav>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-950">
          <p role="status" className="mb-4 text-xs text-slate-400">{saveStatus}</p>
          {activeTab === 'profiles' && <ProfileMenu profile={profile} profiles={profiles} onCreate={onCreateProfile} onSwitch={onSwitchProfile} />}
          {activeTab === 'matches' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-semibold text-slate-200">Liste des matchs ({filteredMatches.length})</h3>
                <button
                  onClick={() => {
                    const newId = 'new';
                    const newMatch = {
                      id: newId,
                      homeTeam: '',
                      awayTeam: '',
                      ...defaultMatchSchedule(),
                      markets: []
                    };
                    startEditMatch(newMatch);
                  }}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-500 transition"
                >
                  <Plus className="h-4 w-4" />
                  Nouveau Match
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <SportFilter value={matchSportFilter} onChange={setMatchSportFilter} />
                <select aria-label="Filtrer par présence de positions" value={matchPositionFilter}
                  onChange={(event) => setMatchPositionFilter(event.target.value)}
                  className="rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 text-[10px] text-slate-300">
                  <option value="all">Tous les matchs</option>
                  <option value="with">Avec positions</option>
                  <option value="without">Sans position</option>
                </select>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900/50">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-800/50 text-slate-400 uppercase text-[10px] font-bold tracking-wider">
                    <tr>
                      <th className="px-4 py-3">Équipes</th>
                      <th className="px-4 py-3">Date, heure et sport</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {matchRows.length === 0 && <tr>
                      <td colSpan={3} className="px-4 py-6 text-center text-slate-400">
                        {matches.length === 0 ? 'Aucun match enregistré.' : 'Aucun match ne correspond aux filtres.'}
                      </td>
                    </tr>}
                    {matchRows.map(({ match, positionCount }) => (
                      <tr key={match.id} className="hover:bg-slate-800/30 transition-colors">
                        <td className="px-4 py-4">
                          {editingMatchId === match.id ? (
                            <div className="space-y-2">
                              {editingMatchId === 'new' && <SportSelect value={matchDraft.sport} placeholder="Choisir un sport"
                                onChange={(sport) => setMatchDraft({ ...matchDraft, sport, homeTeam: '', awayTeam: '' })} />}
                              {(editingMatchId !== 'new' || matchDraft.sport) && (
                              <div key={matchDraft.sport} className="flex items-start gap-2">
                              <ParticipantSelect onCreate={editingMatchId === 'new' ? (name) => participants.includes(name) ? '' : onAddParticipant(name) : undefined} label="Participant à domicile" participants={editingMatchId === 'new' ? participantsForSport(participants, matches, matchDraft.sport, [matchDraft.homeTeam, matchDraft.awayTeam]) : participants} value={matchDraft.homeTeam} otherParticipant={matchDraft.awayTeam} onChange={(name) => setMatchDraft({ ...matchDraft, homeTeam: name })} className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs w-32 text-white" />
                              <span className="text-slate-600 text-[10px]">VS</span>
                              <ParticipantSelect onCreate={editingMatchId === 'new' ? (name) => participants.includes(name) ? '' : onAddParticipant(name) : undefined} label="Participant visiteur" participants={editingMatchId === 'new' ? participantsForSport(participants, matches, matchDraft.sport, [matchDraft.homeTeam, matchDraft.awayTeam]) : participants} value={matchDraft.awayTeam} otherParticipant={matchDraft.homeTeam} onChange={(name) => setMatchDraft({ ...matchDraft, awayTeam: name })} className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs w-32 text-white" />
                              </div>
                              )}
                            </div>
                          ) : (
                            <button type="button" aria-haspopup="dialog" title="Voir les positions du match"
                              onClick={() => setPositionsMatchId(match.id)}
                              className="min-h-8 text-left font-semibold text-indigo-200 underline decoration-indigo-400/40 underline-offset-4 hover:text-white hover:decoration-indigo-300">
                              {match.homeTeam} <span className="mx-1 text-slate-400">vs</span> {match.awayTeam}
                              {positionCount > 0 && <span className="ml-1.5 inline-block whitespace-nowrap text-xs font-medium text-slate-400">
                                ({positionCount} {positionCount === 1 ? 'position' : 'positions'})
                              </span>}
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-4 text-slate-400">
                          {editingMatchId === match.id ? (
                            <div className="flex items-center gap-2">
                              <input
                                type="date"
                                className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white"
                                value={matchDraft.matchDate}
                                onChange={e => setMatchDraft({ ...matchDraft, matchDate: e.target.value })}
                              />
                              <input
                                type="time"
                                className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs text-white"
                                value={matchDraft.matchTime}
                                onChange={e => setMatchDraft({ ...matchDraft, matchTime: e.target.value })}
                              />
                            {editingMatchId !== 'new' && <SportSelect value={matchDraft.sport} onChange={(sport) => setMatchDraft({ ...matchDraft, sport })} />}
                            </div>
                          ) : (
                            <span>{formatMatchDate(match.matchDate)} {match.matchTime} · {MATCH_SPORTS[match.sport] ?? 'Sport non renseigné'}</span>
                          )}
                        </td>
                        <td className="px-4 py-4 text-right">
                          <div className="flex justify-end gap-2">
                            {editingMatchId === match.id ? (
                              <>
                                <button
                                  onClick={saveMatchEdit}
                                  disabled={(editingMatchId === 'new' && !matchDraft.sport) || !matchDraft.homeTeam || !matchDraft.awayTeam || matchDraft.homeTeam === matchDraft.awayTeam}
                                  className="p-1.5 bg-emerald-600 rounded text-white hover:bg-emerald-500 disabled:opacity-40"
                                  title="Enregistrer"
                                >
                                  <Save className="h-4 w-4" />
                                </button>
                                <button
                                  onClick={() => setEditingMatchId(null)}
                                  className="p-1.5 bg-slate-700 rounded text-slate-300 hover:bg-slate-600"
                                  title="Annuler"
                                >
                                  <X className="h-4 w-4" />
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  onClick={() => startEditMatch(match)}
                                  className="p-1.5 bg-blue-600/20 text-blue-400 rounded hover:bg-blue-600/30 transition"
                                  title="Modifier"
                                >
                                  <Pencil className="h-4 w-4" />
                                </button>
                                <button
                                  onClick={() => setPendingDelete({ type: 'match', key: match.id, label: `${match.homeTeam} – ${match.awayTeam}` })}
                                  className="p-1.5 bg-rose-600/20 text-rose-400 rounded hover:bg-rose-600/30 transition"
                                  title="Supprimer"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'teams' && (
            <div className="max-w-2xl mx-auto">
              <h3 className="text-lg font-semibold text-slate-200 mb-6">Équipes et joueurs ({participants.length})</h3>
              
              <form onSubmit={createParticipant} className="mb-5 flex flex-wrap items-end gap-2">
                <label className="min-w-0 flex-1 basis-48 text-sm text-slate-300">
                  Nom de l’équipe ou du joueur
                  <input required maxLength={60} value={newParticipant} onChange={(event) => { setNewParticipant(event.target.value); setParticipantError(''); }} className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100" />
                </label>
                <button type="submit" disabled={creatingParticipant} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-500">Créer le participant</button>
                {participantError && <p role="alert" className="w-full text-xs text-rose-300">{participantError}</p>}
              </form>
              <div className="grid gap-3">
                {participants.map(team => (
                  <div key={team} className="flex items-center justify-between p-3 rounded-xl border border-slate-800 bg-slate-900/50 hover:border-slate-700 transition-colors">
                    {editingTeam === team ? (
                      <div className="flex-1 flex gap-2 mr-4">
                        <input
                          autoFocus
                          className="flex-1 bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-sm text-slate-100"
                          value={teamDraft}
                          onChange={e => setTeamDraft(e.target.value)}
                        />
                        <button
                          onClick={() => handleRenameTeam(team, teamDraft)}
                          className="bg-emerald-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold hover:bg-emerald-500"
                        >
                          Valider
                        </button>
                        <button
                          onClick={() => setEditingTeam(null)}
                          className="bg-slate-800 text-slate-300 px-3 py-1.5 rounded-lg text-xs hover:bg-slate-700"
                        >
                          Annuler
                        </button>
                      </div>
                    ) : (
                      <>
                        <span className="font-medium text-slate-200">{team}</span>
                        <div className="flex gap-2">
                          <button
                            onClick={() => {
                              setEditingTeam(team);
                              setTeamDraft(team);
                            }}
                            className="p-2 text-slate-400 hover:text-blue-400 transition"
                            title="Renommer"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button type="button" aria-label={`Supprimer ${team}`} onClick={() => setPendingDelete({ type: 'team', key: team, label: team })} className="rounded p-2 text-rose-400 hover:bg-rose-500/10">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
              
              <p className="mt-6 text-xs text-slate-500 italic">
                Supprimer une équipe supprime aussi ses matchs et les positions associées.
              </p>
            </div>
          )}

          {activeTab === 'markets' && (
            <section className="mx-auto max-w-2xl space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-lg font-semibold text-slate-200">Catalogue des marchés ({marketCatalog.length})</h3>
                <button type="button" onClick={() => setMarketDraft({ name: '', sport: marketFilter === 'all' ? '' : marketFilter })} className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-500">
                  Ajouter un marché
                </button>
              </div>
              {marketDraft && (
                <form onSubmit={saveMarket} className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-800 p-3">
                  <label className="min-w-0 flex-1 basis-48 text-sm text-slate-300">
                    {marketDraft.id ? 'Nom du marché' : 'Nom du nouveau marché'}
                    <input autoFocus required maxLength={80} value={marketDraft.name} onChange={(event) => setMarketDraft({ ...marketDraft, name: event.target.value })} className="mt-1 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100" />
                  </label>
                  <label className="text-sm text-slate-300">
                    Catégorie
                    <select required disabled={Boolean(presetMarketSport(marketDraft.id))}
                      value={marketDraft.sport} onChange={(event) => setMarketDraft({ ...marketDraft, sport: event.target.value })}
                      className="mt-1 block rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100">
                      <option value="" disabled>À classer</option>
                      {Object.entries(MATCH_SPORTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                    </select>
                  </label>
                  <button type="button" onClick={() => setMarketDraft(null)} className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:bg-slate-800">Annuler</button>
                  <button type="submit" className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-500">Enregistrer</button>
                </form>
              )}
              <label className="block text-sm text-slate-300">
                Filtrer par catégorie
                <select value={marketFilter} onChange={(event) => setMarketFilter(event.target.value)}
                  className="ml-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100">
                  <option value="all">Toutes les catégories</option>
                  {Object.entries(marketCategories).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </label>
              {Object.entries(marketCategories).filter(([category]) => marketFilter === 'all' || marketFilter === category)
                .map(([category, label]) => {
                  const items = marketsByCategory[category].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
                  return <section key={category} className="space-y-2">
                    <h4 className="font-semibold text-slate-200">{label} ({items.length})</h4>
                    {items.length === 0 && <p className="text-sm text-slate-400">Aucun marché dans cette catégorie.</p>}
                    <ul className="space-y-2">
                      {items.map((item) => (
                        <li key={item.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/50 p-3">
                          <span className="min-w-0 break-words text-sm text-slate-200">{item.name}</span>
                          <div className="flex shrink-0 gap-1"><button type="button" aria-label={`Modifier ${item.name}`} onClick={() => setMarketDraft({ ...item, sport: category })} className="rounded-lg px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800">
                            Modifier
                          </button>
                            <button type="button" aria-label={`Supprimer ${item.name}`} onClick={() => setPendingDelete({ type: 'market', key: item.id, label: item.name })} className="rounded-lg p-2 text-rose-400 hover:bg-rose-500/10">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>;
                })}
            </section>
          )}

          {activeTab === 'statistics' && (
            <section className="space-y-4">
              <div>
                <h3 className="text-lg font-semibold text-slate-200">Moyennes par marché</h3>
                <p className="mt-1 text-sm text-slate-400">
                  {statisticsProfileFilter === 'all' ? `Tous les profils (${profiles.length})` : `Profil : ${profiles.find(({ id }) => id === statisticsProfileFilter)?.name ?? profile.name}`}
                  {' · '}{statisticsSportFilter === 'all' ? 'Tous les sports' : statisticsSportFilter === 'unknown' ? 'Sport non classé' : MATCH_SPORTS[statisticsSportFilter]}
                  {' · '}Positions ouvertes et fermées. La réussite est calculée sur les positions clôturées avec un résultat positif. La liability moyenne porte sur les positions Lay.
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
                <label className="text-sm text-slate-300">
                  Profil
                  <select value={statisticsProfileFilter} onChange={(event) => setStatisticsProfileFilter(event.target.value)}
                    className="ml-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100">
                    <option value="all">Tous les profils</option>
                    {profiles.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </select>
                </label>
                <label className="text-sm text-slate-300">
                  Sport
                  <select value={statisticsSportFilter} onChange={(event) => setStatisticsSportFilter(event.target.value)}
                    className="ml-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100">
                    <option value="all">Tous les sports</option>
                    {Object.entries(MATCH_SPORTS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                    <option value="unknown">Non classé</option>
                  </select>
                </label>
                <label className="text-sm text-slate-300">
                  Trier les marchés
                  <select value={statisticsSort} onChange={(event) => setStatisticsSort(event.target.value)}
                    className="ml-2 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100">
                    <option value="positions">Plus de positions d’abord</option>
                    <option value="alphabetical">Ordre alphabétique</option>
                  </select>
                </label>
              </div>
              {marketStatisticsLoading ? (
                <p role="status" className="rounded-xl border border-dashed border-slate-800 p-6 text-sm text-slate-400">Chargement des statistiques…</p>
              ) : marketStatisticsError ? (
                <p role="alert" className="rounded-xl border border-rose-900/60 bg-rose-950/30 p-4 text-sm text-rose-300">{marketStatisticsError}</p>
              ) : sortedMarketAverages.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-800 p-6 text-sm text-slate-400">Aucune position à analyser.</p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-800">
                  <table className="w-full min-w-[820px] text-left text-sm">
                    <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
                      <tr>
                        <th className="px-4 py-3">Marché</th>
                        <th className="px-4 py-3 text-right">Positions</th>
                        <th className="px-4 py-3 text-right">Cote moyenne</th>
                        <th className="px-4 py-3 text-right">Mise moyenne</th>
                        <th className="px-4 py-3 text-right">Liability moyenne (Lay)</th>
                        <th className="px-4 py-3 text-right">Pourcentage de réussite</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800 bg-slate-950/50">
                      {sortedMarketAverages.map((market) => (
                        <tr key={market.key}>
                          <th scope="row" className="px-4 py-3 font-medium text-slate-200">{market.name}</th>
                          <td className="px-4 py-3 text-right tabular-nums text-slate-300">{market.count}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-200">{(market.oddsTotal / market.count).toFixed(2)}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-200">{(market.stakeTotal / market.count).toFixed(2)} €</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-200">{market.layCount ? <>{(market.layLiabilityTotal / market.layCount).toFixed(2)} € <span className="font-sans text-xs text-slate-500">({market.layCount} Lay)</span></> : '—'}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-200">{market.resolvedCount ? `${((market.wins / market.resolvedCount) * 100).toFixed(1)}% (${market.resolvedCount})` : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {activeTab === 'settings' && (
            <div className="max-w-md mx-auto">
              <h3 className="text-lg font-semibold text-slate-200 mb-6">Configuration Globale</h3>
              
              <div className="space-y-6">
                <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-6">
                  <label className="block text-sm font-semibold text-slate-300 mb-2">Capital de départ (Bankroll)</label>
                  <div className="flex gap-3">
                    <input
                      type="number"
                      className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-4 py-2 text-slate-100 font-mono"
                      value={bankrollDraft}
                      onChange={e => setBankrollDraft(e.target.value)}
                    />
                    <button
                      onClick={saveBankroll}
                      className="bg-emerald-600 text-white px-4 py-2 rounded-xl text-sm font-bold hover:bg-emerald-500 transition"
                    >
                      Mettre à jour
                    </button>
                  </div>
                  <p className="mt-3 text-[10px] text-slate-500 uppercase tracking-wider font-bold">Valeur actuelle : {bankroll.toFixed(2)} €</p>
                </div>

                <FootballCompetitionSettings />
                <div className="p-4 rounded-xl border border-blue-500/20 bg-blue-500/5 text-xs text-blue-300">
                  <p>Le back office permet de modifier directement les valeurs en base de données. Toute modification est immédiatement synchronisée.</p>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
      {positionsMatch && <MatchPositions match={positionsMatch} activeBets={activeBets} closedBets={closedBets}
        getExitOdds={getExitOdds} pnlFor={pnlFor} onClose={() => setPositionsMatchId(null)} />}
      {pendingDelete && (
        <dialog
          ref={(dialog) => { if (dialog && !dialog.open) dialog.showModal(); }}
          onClose={() => setPendingDelete(null)}
          aria-labelledby="back-office-delete-title"
          className="m-auto w-[calc(100%_-_2rem)] max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 backdrop:bg-black/60"
        >
          <h3 id="back-office-delete-title" className="text-base font-semibold">Supprimer « {pendingDelete.label} » ?</h3>
          <p className="mt-2 text-sm text-slate-300">
            {impact.removedMatches} match(s), {impact.removedActive} position(s) active(s) et {impact.removedClosed} position(s) fermée(s) seront supprimés.
          </p>
          {impact.removedClosed > 0 && <p className="mt-2 text-sm text-slate-300">
            Ajustement du solde : {impact.bankrollAdjustment > 0 ? '+' : ''}{impact.bankrollAdjustment.toFixed(2)} €.
          </p>}
          {!impact.nextMatch && <p className="mt-2 text-sm text-amber-300">Ajoute d’abord un autre match avec un marché pour garder le simulateur utilisable.</p>}
          <form method="dialog" className="mt-4 flex justify-end gap-2">
            <button type="submit" className="rounded-lg px-3 py-2 text-sm hover:bg-slate-800">Annuler</button>
            <button type="button" disabled={!impact.nextMatch} onClick={() => {
              onDeleteItem(pendingDelete.type, pendingDelete.key);
              setPendingDelete(null);
            }} className="rounded-lg bg-rose-600 px-3 py-2 text-sm font-semibold text-white hover:bg-rose-500 disabled:opacity-40">
              Supprimer définitivement
            </button>
          </form>
        </dialog>
      )}
    </div>
  );
}
