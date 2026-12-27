import React, { useEffect, useRef, useState } from 'react';
import {
  BEGINNER_CAMPAIGNS,
  CIVILIZATIONS,
  CIVILIZATION_LIST,
  HISTORICAL_SCENARIO_LIST,
  MAP_PRESET_LIST,
  PLAYER_COLORS,
  SCENARIOS,
  VETERAN_CAMPAIGNS,
  type AIDifficulty,
  type CivId,
  type GamePace,
  type GameSnapshot,
  type LobbyRoomState,
  type MapGrid,
  type MapPresetId,
  type MatchConfig,
  type ScenarioDefinition,
  type ScenarioId,
} from '@samrajya/shared';
import {
  checkServerHealth,
  GameClientNet,
  loadSavedCustomServer,
  loadStoredSession,
  resolveMultiplayerTarget,
  saveCustomServer,
  saveStoredSession,
} from './net/clientNet';
import { CodexModal } from './ui/CodexModal';
import { GameView } from './ui/GameView';
import { CivCrest } from './ui/HudIcons';
import { LobbyView } from './ui/LobbyView';
import { SCENARIO_ART, ScenarioModal } from './ui/ScenarioModal';
import { TechTreeModal } from './ui/TechTreeModal';

const CAMPAIGN_STORAGE_KEY = 'samrajya_completed_campaigns_v1';

function loadCompletedCampaigns(): Set<string> {
  try {
    const raw = window.localStorage.getItem(CAMPAIGN_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr) : new Set();
  } catch {
    return new Set();
  }
}

function saveCompletedCampaigns(set: Set<string>): void {
  try {
    window.localStorage.setItem(CAMPAIGN_STORAGE_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore storage quota / private mode
  }
}

type Screen = 'menu' | 'lobby' | 'game';

interface ChatMsg {
  senderName: string;
  senderColor: string;
  text: string;
  time: number;
}

const ART_BASE = `${import.meta.env.BASE_URL}art/`;

export const App: React.FC = () => {
  const [screen, setScreen] = useState<Screen>('menu');
  const [menuTab, setMenuTab] = useState<'campaigns' | 'skirmish' | 'scenarios' | 'multiplayer'>('campaigns');
  const [campaignTrackTab, setCampaignTrackTab] = useState<'beginner' | 'veteran'>('beginner');
  const [completedCampaigns, setCompletedCampaigns] = useState<Set<string>>(() => loadCompletedCampaigns());
  const [codexOpen, setCodexOpen] = useState(false);
  const [techTreeOpen, setTechTreeOpen] = useState(false);
  const [activeScenarioModal, setActiveScenarioModal] = useState<ScenarioDefinition | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Player Profile & Solo Skirmish Settings
  const [playerName, setPlayerName] = useState('Maharaja');
  const [selectedCiv, setSelectedCiv] = useState<CivId>('chola');
  const [mapPreset, setMapPreset] = useState<MapPresetId>('indo_gangetic');
  const [mapSize, setMapSize] = useState<'small' | 'medium' | 'large'>('medium');
  const [pace, setPace] = useState<GamePace>('blitz');
  const [aiCount, setAiCount] = useState(1);
  const [aiDifficulty, setAiDifficulty] = useState<AIDifficulty>('medium');
  const [joinCodeInput, setJoinCodeInput] = useState('');

  // Network / Session state
  const [room, setRoom] = useState<LobbyRoomState | null>(null);
  const [playerId, setPlayerId] = useState<number>(1);
  const [mapGrid, setMapGrid] = useState<MapGrid | null>(null);
  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);
  const [pingMs, setPingMs] = useState<number | undefined>(undefined);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [savedSession, setSavedSession] = useState(() => loadStoredSession());
  const [connectStatus, setConnectStatus] = useState<string | null>(null);
  const [serverStatus, setServerStatus] = useState<'checking' | 'online' | 'waking' | 'offline'>('checking');
  const [serverRooms, setServerRooms] = useState<number>(0);
  const [customServerInput, setCustomServerInput] = useState(() => loadSavedCustomServer());
  const [showServerConfig, setShowServerConfig] = useState(false);
  const [serverCheckNonce, setServerCheckNonce] = useState(0);

  const netRef = useRef<GameClientNet | null>(null);
  const serverTarget = resolveMultiplayerTarget(customServerInput);

  useEffect(() => {
    const net = new GameClientNet({
      onRoomJoined: (_code, pid, lobbyRoom) => {
        setErrorBanner(null);
        setPlayerId(pid);
        setRoom(lobbyRoom);
        setSavedSession(loadStoredSession());
        if (lobbyRoom.status === 'lobby') setScreen('lobby');
      },
      onRoomUpdated: (lobbyRoom) => {
        setRoom(lobbyRoom);
      },
      onGameStarted: (pid, map, initialSnap) => {
        setErrorBanner(null);
        setPlayerId(pid);
        setMapGrid(map);
        setSnapshot(initialSnap);
        setScreen('game');
      },
      onSnapshot: (snap) => {
        setSnapshot(snap);
      },
      onChat: (senderName, senderColor, text, time) => {
        setChat((prev) => [...prev.slice(-40), { senderName, senderColor, text, time }]);
      },
      onError: (msg) => {
        setConnectStatus(null);
        setErrorBanner(msg);
        setTimeout(() => setErrorBanner((cur) => (cur === msg ? null : cur)), 6500);
      },
      onStatus: (msg) => {
        setConnectStatus(msg);
      },
      onConnectionChange: (_connected, rtt) => {
        if (rtt !== undefined) setPingMs(rtt);
      },
    });
    netRef.current = net;

    // Auto-detect shareable join link `/?room=ABCD` (and optional `&server=...`)
    const params = new URLSearchParams(window.location.search);
    const serverParam = params.get('server');
    if (serverParam) {
      setCustomServerInput(serverParam);
      net.setCustomServerOverride(serverParam);
    }
    const roomParam = params.get('room');
    if (roomParam && roomParam.trim().length >= 3) {
      const code = roomParam.trim().toUpperCase();
      setJoinCodeInput(code);
      setMenuTab('multiplayer');
    }

    return () => {
      net.disconnect(false);
    };
  }, []);

  // Proactively wake & check multiplayer server health whenever the Multiplayer tab is open!
  useEffect(() => {
    if (screen !== 'menu' || menuTab !== 'multiplayer') return;
    let cancelled = false;
    let retryTimer: number | null = null;
    const target = resolveMultiplayerTarget(customServerInput);
    netRef.current?.setCustomServerOverride(customServerInput);

    const probe = async (attempt: number) => {
      if (cancelled) return;
      setServerStatus(attempt === 1 ? 'checking' : 'waking');
      const res = await checkServerHealth(target.httpBase, 9000);
      if (cancelled) return;
      if (res.ok) {
        setServerStatus('online');
        setServerRooms(res.rooms ?? 0);
      } else if (target.isExternalCloud && attempt < 5) {
        setServerStatus('waking');
        retryTimer = window.setTimeout(() => {
          void probe(attempt + 1);
        }, 5000);
      } else {
        setServerStatus('offline');
      }
    };

    void probe(1);
    return () => {
      cancelled = true;
      if (retryTimer !== null) clearTimeout(retryTimer);
    };
  }, [screen, menuTab, customServerInput, serverCheckNonce]);

  const launchSoloSkirmish = () => {
    const otherCivs = CIVILIZATION_LIST.filter((c) => c.id !== selectedCiv);
    const players: MatchConfig['players'] = [
      {
        id: 1,
        name: playerName || 'Maharaja',
        civ: selectedCiv,
        team: 1,
        color: PLAYER_COLORS[0],
        isAI: false,
      },
    ];
    for (let i = 0; i < aiCount; i++) {
      const aiCiv = otherCivs[i % otherCivs.length];
      players.push({
        id: i + 2,
        name: `${aiCiv.name} (AI)`,
        civ: aiCiv.id,
        team: i + 2,
        color: PLAYER_COLORS[(i + 1) % PLAYER_COLORS.length],
        isAI: true,
        aiDifficulty,
      });
    }
    setChat([]);
    netRef.current?.startLocalMatch(
      {
        mode: 'skirmish',
        mapPreset,
        mapSize,
        pace,
        seed: Math.floor(Math.random() * 900_000) + 100_000,
        allowAiTakeover: false,
        players,
      },
      1,
    );
  };

  // Persist Campaign Victory medals when the player wins any campaign mission!
  useEffect(() => {
    if (!snapshot || snapshot.winnerTeam === null || !snapshot.scenarioId) return;
    const me = snapshot.players.find((p) => p.id === playerId);
    if (me && snapshot.winnerTeam === me.team) {
      setCompletedCampaigns((prev) => {
        if (prev.has(snapshot.scenarioId!)) return prev;
        const next = new Set(prev);
        next.add(snapshot.scenarioId!);
        saveCompletedCampaigns(next);
        return next;
      });
    }
  }, [snapshot?.winnerTeam, snapshot?.scenarioId, playerId]);

  const launchSoloScenario = (scenario: ScenarioDefinition, chosenSideIdx: number) => {
    const resolvedDiff = scenario.enemyAiDifficulty ?? aiDifficulty;
    const players: MatchConfig['players'] = scenario.sides.map((side, idx) => ({
      id: idx + 1,
      name: idx === chosenSideIdx ? `${playerName} (${side.rulerName})` : `${side.rulerName} (AI)`,
      civ: side.civ,
      team: side.team,
      color: side.color,
      isAI: idx !== chosenSideIdx,
      aiDifficulty: resolvedDiff,
    }));
    setActiveScenarioModal(null);
    setChat([]);
    netRef.current?.startLocalMatch(
      {
        mode: 'scenario',
        mapPreset: scenario.mapPreset,
        scenarioId: scenario.id,
        mapSize: scenario.mapSize,
        pace: scenario.track === 'beginner' ? 'blitz' : pace,
        seed: scenario.seed,
        allowAiTakeover: false,
        players,
      },
      chosenSideIdx + 1,
    );
  };

  const getNextCampaign = (scId?: ScenarioId): ScenarioDefinition | null => {
    if (!scId) return null;
    const bIdx = BEGINNER_CAMPAIGNS.findIndex((c) => c.id === scId);
    if (bIdx >= 0 && bIdx < BEGINNER_CAMPAIGNS.length - 1) return BEGINNER_CAMPAIGNS[bIdx + 1];
    if (bIdx === BEGINNER_CAMPAIGNS.length - 1) return VETERAN_CAMPAIGNS[0];
    const vIdx = VETERAN_CAMPAIGNS.findIndex((c) => c.id === scId);
    if (vIdx >= 0 && vIdx < VETERAN_CAMPAIGNS.length - 1) return VETERAN_CAMPAIGNS[vIdx + 1];
    return null;
  };

  const handleHostRoom = () => {
    setChat([]);
    netRef.current?.connectAndSend(
      { type: 'create_room', playerName: playerName || 'Raja' },
      playerName || 'Raja',
    );
  };

  const handleJoinRoom = (codeOverride?: string) => {
    const code = (codeOverride ?? joinCodeInput).trim().toUpperCase();
    if (!code) {
      setErrorBanner('Enter a 4-letter room code to join.');
      return;
    }
    setChat([]);
    netRef.current?.connectAndSend(
      {
        type: 'join_room',
        roomCode: code,
        playerName: playerName || 'Commander',
        sessionToken: savedSession?.roomCode === code ? savedSession.sessionToken : undefined,
      },
      playerName || 'Commander',
    );
  };

  const handleReconnectSaved = () => {
    if (!savedSession) return;
    netRef.current?.connectAndSend(
      {
        type: 'reconnect_room',
        roomCode: savedSession.roomCode,
        sessionToken: savedSession.sessionToken,
      },
      savedSession.playerName,
    );
  };

  const exitToMenu = () => {
    netRef.current?.disconnect(true);
    setSavedSession(null);
    setRoom(null);
    setSnapshot(null);
    setMapGrid(null);
    setScreen('menu');
  };

  if (screen === 'game' && mapGrid && snapshot) {
    const activePlayer = snapshot.players.find((p) => p.id === playerId);
    const builtTypes = new Set(
      snapshot.buildings
        .filter((b) => b.ownerId === playerId && b.built)
        .map((b) => b.type),
    );
    const nextCampaign = getNextCampaign(snapshot.scenarioId);
    const currentScenario = snapshot.scenarioId ? SCENARIOS[snapshot.scenarioId] : undefined;
    return (
      <>
        <GameView
          map={mapGrid}
          snapshot={snapshot}
          playerId={playerId}
          isMultiplayer={!netRef.current?.getIsLocalMode()}
          pingMs={pingMs}
          chat={chat}
          nextCampaignTitle={nextCampaign?.title}
          onNextCampaign={
            nextCampaign ? () => launchSoloScenario(nextCampaign, 0) : undefined
          }
          onReplayMission={
            currentScenario ? () => launchSoloScenario(currentScenario, 0) : undefined
          }
          onCommand={(cmd) => netRef.current?.sendCommand(cmd)}
          onSendChat={(text) => netRef.current?.sendWs({ type: 'chat', text })}
          onOpenCodex={() => setCodexOpen((v) => !v)}
          onOpenTechTree={() => setTechTreeOpen((v) => !v)}
          onExitToMenu={exitToMenu}
        />
        {codexOpen && <CodexModal onClose={() => setCodexOpen(false)} />}
        {techTreeOpen && (
          <TechTreeModal
            initialCiv={activePlayer?.civ ?? selectedCiv}
            activePlayer={activePlayer}
            builtTypes={builtTypes}
            onClose={() => setTechTreeOpen(false)}
          />
        )}
      </>
    );
  }

  if (screen === 'lobby' && room) {
    return (
      <>
        {errorBanner && <div className="error-toast">{errorBanner}</div>}
        <LobbyView
          room={room}
          playerId={playerId}
          chat={chat}
          onSendWs={(msg) => netRef.current?.sendWs(msg)}
          onLeave={exitToMenu}
          onOpenCodex={() => setCodexOpen(true)}
        />
        {codexOpen && <CodexModal onClose={() => setCodexOpen(false)} />}
      </>
    );
  }

  const activeCiv = CIVILIZATIONS[selectedCiv];

  return (
    <div className="menu-backdrop-wrap">
      <div className="menu-keyart-bg" style={{ backgroundImage: `url(${ART_BASE}hero-keyart.jpg)` }} />
      <div className="menu-keyart-scrim" />
      <div className="menu-shell">
      {errorBanner && <div className="error-toast">{errorBanner}</div>}

      <header className="hero-header hero-showcase">
        <div
          className="hero-artwork-banner"
          style={{ backgroundImage: `url(${ART_BASE}hero-keyart.jpg)` }}
        />
        <div className="hero-artwork-overlay" />
        <div className="hero-title-block">
          <span className="eyebrow">c. 750–1700 CE · Real-Time Strategy</span>
          <h1 className="brand-title">SĀMRĀJYA</h1>
          <p className="hero-sub">
            Empires of Medieval India — Command the Four-Fold <em>Chaturanga</em>, Wootz Steel Forges,{' '}
            <em>Eri</em> Reservoirs &amp; <em>Topkhana</em> Artillery
          </p>
        </div>

        <div className="hero-right">
          <div className="name-box">
            <label>Commander Name</label>
            <input
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              maxLength={22}
            />
          </div>
          <button className="btn-secondary" onClick={() => setTechTreeOpen(true)}>
            Tech Tree
          </button>
          <button className="btn-secondary" onClick={() => setCodexOpen(true)}>
            📜 Historical Codex
          </button>
        </div>
      </header>

      {savedSession && (
        <div className="reconnect-banner">
          <span>
            Active multiplayer session found in Room <strong>{savedSession.roomCode}</strong>.
          </span>
          <div>
            <button className="btn-primary btn-small" onClick={handleReconnectSaved}>
              Reconnect
            </button>{' '}
            <button
              className="btn-ghost btn-small"
              onClick={() => {
                saveStoredSession(null);
                setSavedSession(null);
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <nav className="menu-tabs">
        <button
          className={menuTab === 'campaigns' ? 'active' : ''}
          onClick={() => setMenuTab('campaigns')}
        >
          📜 Campaigns (10 Quests)
        </button>
        <button
          className={menuTab === 'skirmish' ? 'active' : ''}
          onClick={() => setMenuTab('skirmish')}
        >
          ⚔ Solo Skirmish
        </button>
        <button
          className={menuTab === 'scenarios' ? 'active' : ''}
          onClick={() => setMenuTab('scenarios')}
        >
          🏰 Historical Battles (4)
        </button>
        <button
          className={menuTab === 'multiplayer' ? 'active' : ''}
          onClick={() => setMenuTab('multiplayer')}
        >
          🌐 Multiplayer &amp; LAN (2–8)
        </button>
      </nav>

      {menuTab === 'campaigns' && (() => {
        const beginnerDone = BEGINNER_CAMPAIGNS.filter((c) => completedCampaigns.has(c.id)).length;
        const veteranDone = VETERAN_CAMPAIGNS.filter((c) => completedCampaigns.has(c.id)).length;
        const list = campaignTrackTab === 'beginner' ? BEGINNER_CAMPAIGNS : VETERAN_CAMPAIGNS;
        return (
          <main className="campaigns-shell">
            <div className="campaign-track-switcher">
              <button
                className={`track-card ${campaignTrackTab === 'beginner' ? 'active beginner' : ''}`}
                onClick={() => setCampaignTrackTab('beginner')}
              >
                <div className="track-card-top">
                  <span className="pill pill-emerald">FOR FIRST-TIME PLAYERS</span>
                  <span className="track-progress">{beginnerDone} / 5 Conquered</span>
                </div>
                <h3>🌱 The Royal Path — Learn Sāmrājya</h3>
                <p className="small muted">
                  5 guided story campaigns inspired by Age of Empires II. Learn herding, irrigation, naval fleets, Wootz Steel, Relics, Castles, Town Bell, Topkhana artillery, and raising the Taj Mahal!
                </p>
              </button>

              <button
                className={`track-card ${campaignTrackTab === 'veteran' ? 'active veteran' : ''}`}
                onClick={() => setCampaignTrackTab('veteran')}
              >
                <div className="track-card-top">
                  <span className="pill pill-crimson">FOR VETERAN COMMANDERS</span>
                  <span className="track-progress">{veteranDone} / 5 Conquered</span>
                </div>
                <h3>🔥 Chronicles of the Samrat — Master Campaigns</h3>
                <p className="small muted">
                  5 high-stakes legendary quests with escalating siege waves, amphibious armadas, Relic heists, artillery breakouts, and a two-act zero-gold Maratha guerrilla coronation!
                </p>
              </button>
            </div>

            <div className="campaign-missions-grid">
              {list.map((c) => {
                const done = completedCampaigns.has(c.id);
                const lead = c.sides[0];
                const leadCiv = CIVILIZATIONS[lead.civ];
                return (
                  <article
                    key={c.id}
                    className={`panel campaign-card ${done ? 'conquered' : ''}`}
                    style={{ '--civ-accent': leadCiv.palette.banner } as React.CSSProperties}
                  >
                    <div
                      className="campaign-card-art"
                      style={{ backgroundImage: `url(${SCENARIO_ART[c.id] || `${ART_BASE}hero-keyart.jpg`})` }}
                    >
                      <div className="scenario-art-vignette" />
                      <div className="campaign-card-top-badges">
                        <span className={`pill ${campaignTrackTab === 'veteran' ? 'pill-crimson' : 'pill-emerald'}`}>
                          {c.difficultyBadge}
                        </span>
                        <span className="pill subtle-pill">{c.year}</span>
                        {done && <span className="pill pill-gold">★ VICTORY</span>}
                      </div>
                      <div className="campaign-card-civ-row">
                        <CivCrest civ={lead.civ} color={lead.color} size={24} />
                        <span>
                          <strong>{leadCiv.name}</strong> · {lead.rulerName}
                        </span>
                      </div>
                    </div>

                    <div className="campaign-card-body">
                      <div className="campaign-title-row">
                        <h3>{c.title}</h3>
                        <span className="tiny muted">⏱ {c.estimatedMinutes}</span>
                      </div>
                      <p className="small muted">{c.briefing}</p>

                      {c.teaches && (
                        <div className="campaign-skills-row">
                          {c.teaches.slice(0, 4).map((t, i) => (
                            <span key={i} className="skill-chip">
                              ✦ {t}
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="campaign-quest-count tiny gold-text">
                        📜 {c.quests?.length ?? 0} Interactive Quests · {c.location}
                      </div>

                      <div className="campaign-card-actions">
                        <button
                          className="btn-primary"
                          onClick={() => launchSoloScenario(c, 0)}
                        >
                          {done ? '↺ Replay Mission' : '▶ Play Mission'}
                        </button>
                        <button
                          className="btn-secondary"
                          onClick={() => setActiveScenarioModal(c)}
                        >
                          Quest Briefing
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </main>
        );
      })()}

      {menuTab === 'skirmish' && (
        <main className="menu-grid">
          <section className="panel">
            <h2>Choose Your Empire (7 Playable Civilizations)</h2>
            <div className="civ-grid">
              {CIVILIZATION_LIST.map((civ) => (
                <button
                  key={civ.id}
                  className={`civ-card ${selectedCiv === civ.id ? 'selected' : ''}`}
                  style={{ '--civ-accent': civ.palette.primary } as React.CSSProperties}
                  onClick={() => setSelectedCiv(civ.id)}
                >
                  <div className="civ-card-head">
                    <span className="portrait-badge">
                      <CivCrest civ={civ.id} color={civ.palette.primary} size={22} />
                      <strong>{civ.name}</strong>
                    </span>
                  </div>
                  <div className="tiny gold-text" style={{ marginTop: 4 }}>{civ.region} · {civ.eraSpan}</div>
                </button>
              ))}
            </div>

            <div className="civ-detail-box">
              <div className="civ-detail-head">
                <h3>{activeCiv.name}</h3>
                <span className="pill">{activeCiv.motto}</span>
              </div>
              <p className="muted small">{activeCiv.summary}</p>
              <div className="civ-landmarks-row">
                <span>🏰 <strong>Castle:</strong> {activeCiv.castleName}</span>
                <span>🛕 <strong>Temple:</strong> {activeCiv.templeName}</span>
                <span>🏛 <strong>Wonder:</strong> {activeCiv.wonderName}</span>
              </div>
              <ul>
                {activeCiv.highlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>
          </section>

          <aside className="panel config-col">
            <h2>Skirmish Setup</h2>

            <label className="field-label">Indian Geography Map</label>
            <div className="map-list">
              {MAP_PRESET_LIST.map((m) => (
                <button
                  key={m.id}
                  className={`map-chip ${mapPreset === m.id ? 'selected' : ''}`}
                  onClick={() => setMapPreset(m.id)}
                >
                  <strong>{m.name}</strong>
                  <span className="tiny muted">{m.tacticalNote}</span>
                </button>
              ))}
            </div>

            <div className="two-col">
              <div>
                <label className="field-label">Pacing</label>
                <div className="segmented">
                  <button
                    className={pace === 'blitz' ? 'active' : ''}
                    onClick={() => setPace('blitz')}
                  >
                    Blitz (15m)
                  </button>
                  <button
                    className={pace === 'classic' ? 'active' : ''}
                    onClick={() => setPace('classic')}
                  >
                    Classic
                  </button>
                </div>
              </div>
              <div>
                <label className="field-label">Map Size</label>
                <div className="segmented">
                  {(['small', 'medium', 'large'] as const).map((sz) => (
                    <button
                      key={sz}
                      className={mapSize === sz ? 'active' : ''}
                      onClick={() => setMapSize(sz)}
                    >
                      {sz[0].toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="two-col">
              <div>
                <label className="field-label">AI Opponents</label>
                <select value={aiCount} onChange={(e) => setAiCount(Number(e.target.value))}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n} Rival Empire{n > 1 ? 's' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label">AI Difficulty</label>
                <select
                  value={aiDifficulty}
                  onChange={(e) => setAiDifficulty(e.target.value as AIDifficulty)}
                >
                  <option value="easy">Easy</option>
                  <option value="medium">Medium</option>
                  <option value="hard">Hard</option>
                </select>
              </div>
            </div>

            <button className="btn-primary full large" onClick={launchSoloSkirmish}>
              Sound the Conch — Start Battle
            </button>
          </aside>
        </main>
      )}

      {menuTab === 'scenarios' && (
        <main className="scenarios-grid">
          {HISTORICAL_SCENARIO_LIST.map((sc) => (
            <article key={sc.id} className="panel scenario-card scenario-card-painted">
              <div
                className="scenario-card-art"
                style={{ backgroundImage: `url(${SCENARIO_ART[sc.id] || `${ART_BASE}hero-keyart.jpg`})` }}
              >
                <div className="scenario-art-vignette" />
                <div className="scenario-art-badges">
                  <span className="pill">{sc.year}</span>
                  <span className="pill subtle-pill">{sc.location}</span>
                </div>
              </div>
              <div className="scenario-card-content">
                <h2>{sc.title}</h2>
                <p className="small muted">{sc.briefing}</p>
                <div className="scenario-matchup">
                  {sc.sides.map((s) => (
                    <span key={s.slotIndex} className="side-badge">
                      <span className="color-dot" style={{ background: s.color }} />
                      {s.label} ({CIVILIZATIONS[s.civ].name})
                    </span>
                  ))}
                </div>
                <div className="scenario-actions">
                  <button className="btn-primary" onClick={() => setActiveScenarioModal(sc)}>
                    Read Briefing &amp; Play Solo
                  </button>
                </div>
              </div>
            </article>
          ))}
        </main>
      )}

      {menuTab === 'multiplayer' && (
        <main className="mp-grid">
          <section className="panel mp-card server-status-card" style={{ gridColumn: '1 / -1' }}>
            <div className="server-status-bar">
              <div className="server-status-left">
                <span className={`status-dot ${serverStatus}`} />
                <div>
                  <strong>
                    {serverStatus === 'online'
                      ? 'Online Multiplayer Server Ready'
                      : serverStatus === 'waking' || serverStatus === 'checking'
                        ? 'Waking Free Cloud Multiplayer Server...'
                        : 'Multiplayer Server Sleeping or Offline'}
                  </strong>
                  <div className="muted tiny">
                    {serverStatus === 'online'
                      ? `Connected to ${serverTarget.displayHost} · ${serverRooms} active ${serverRooms === 1 ? 'room' : 'rooms'} · Zero install for all players`
                      : serverStatus === 'waking' || serverStatus === 'checking'
                        ? `Contacting ${serverTarget.displayHost} (first visit after idle takes ~30s on free hosting; Solo Skirmish & Battles run instantly!)`
                        : `Could not reach ${serverTarget.displayHost}. Click Wake / Retry, or configure a custom server URL below.`}
                  </div>
                </div>
              </div>
              <div className="server-status-actions">
                <button
                  className="btn-small"
                  onClick={() => setServerCheckNonce((n) => n + 1)}
                >
                  {serverStatus === 'online' ? 'Refresh' : 'Wake / Retry'}
                </button>
                <button
                  className="btn-small"
                  onClick={() => setShowServerConfig((v) => !v)}
                >
                  {showServerConfig ? 'Hide Server' : 'Server URL'}
                </button>
              </div>
            </div>

            {connectStatus && (
              <div className="connect-banner">
                <span>⏳ {connectStatus}</span>
                <button
                  className="btn-small"
                  onClick={() => netRef.current?.disconnect(false)}
                >
                  Cancel
                </button>
              </div>
            )}

            {showServerConfig && (
              <div className="custom-server-row">
                <input
                  value={customServerInput}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomServerInput(val);
                    saveCustomServer(val);
                    netRef.current?.setCustomServerOverride(val);
                  }}
                  placeholder="https://samrajya-multiplayer.onrender.com (leave blank for default)"
                />
                {customServerInput && (
                  <button
                    className="btn-small"
                    onClick={() => {
                      setCustomServerInput('');
                      saveCustomServer('');
                      netRef.current?.setCustomServerOverride('');
                    }}
                  >
                    Reset Default
                  </button>
                )}
              </div>
            )}
          </section>

          <section className="panel mp-card">
            <h2>Host a Room (Online or LAN)</h2>
            <p className="muted small">
              Create a 2-8 player war room with an instant 4-letter code and shareable browser link.
              Supports 1v1, 2v2, FFA, Co-op vs AI, Historical Scenarios, reconnect tokens, and AI takeover on disconnect.
            </p>
            <button
              className="btn-primary large full"
              disabled={Boolean(connectStatus)}
              onClick={handleHostRoom}
            >
              {connectStatus ? 'Connecting to Server...' : 'Create Multiplayer Room'}
            </button>
          </section>

          <section className="panel mp-card">
            <h2>Join a Friend’s Room</h2>
            <p className="muted small">
              Enter the 4-letter room code shared by your friend (or open their direct invite link in any browser).
            </p>
            <div className="join-row">
              <input
                className="code-input"
                maxLength={6}
                placeholder="ABCD"
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              />
              <button
                className="btn-primary large"
                disabled={Boolean(connectStatus)}
                onClick={() => handleJoinRoom()}
              >
                {connectStatus ? 'Joining...' : 'Join Room'}
              </button>
            </div>
          </section>
        </main>
      )}

      {codexOpen && <CodexModal onClose={() => setCodexOpen(false)} />}
      {techTreeOpen && (
        <TechTreeModal initialCiv={selectedCiv} onClose={() => setTechTreeOpen(false)} />
      )}
      {activeScenarioModal && (
        <ScenarioModal
          scenario={activeScenarioModal}
          completed={completedCampaigns.has(activeScenarioModal.id)}
          onStartSolo={(sideIdx) => launchSoloScenario(activeScenarioModal, sideIdx)}
          onClose={() => setActiveScenarioModal(null)}
        />
      )}
      </div>
    </div>
  );
};
