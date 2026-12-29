import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ABILITIES,
  BUILDINGS,
  BUILDING_LIST,
  CIVILIZATIONS,
  ERAS,
  isBuildingAvailableForCiv,
  isTechAvailableForCiv,
  isUnitAvailableForCiv,
  TECHS,
  UNITS,
  type BuildingState,
  type BuildingTypeId,
  type EraNumber,
  type FogSnapshot,
  type FormationType,
  type GameCommand,
  type GameSnapshot,
  type MapGrid,
  type ResourceStock,
  type TechId,
  type UnitTypeId,
} from '@samrajya/shared';
import { soundEngine } from '../audio/soundEngine';
import { voiceEngine } from '../audio/voiceEngine';
import { RTSInputController, type SelectionSnapshot } from '../engine/inputController';
import { clampCamera, type CameraState } from '../engine/iso';
import { IsoRenderer } from '../engine/renderer';
import { Renderer3D } from '../engine3d/renderer3d';
import { BuildingEmblem, ResourceIcon, UnitEmblem } from './HudIcons';
import { Minimap } from './Minimap';
import { PostGameStats } from './PostGameStats';

interface ChatMessage {
  senderName: string;
  senderColor: string;
  text: string;
  time: number;
}

interface GameViewProps {
  map: MapGrid;
  snapshot: GameSnapshot;
  playerId: number;
  isMultiplayer: boolean;
  pingMs?: number;
  chat: ChatMessage[];
  nextCampaignTitle?: string;
  onNextCampaign?: () => void;
  onReplayMission?: () => void;
  onCommand: (cmd: GameCommand) => void;
  onSendChat?: (text: string) => void;
  onOpenCodex: () => void;
  onOpenTechTree: () => void;
  onExitToMenu: () => void;
}

const GRID_KEYS = ['Q', 'W', 'E', 'R', 'A', 'S', 'D', 'F', 'Z', 'X', 'C', 'V'] as const;

export const GameView: React.FC<GameViewProps> = ({
  map,
  snapshot,
  playerId,
  isMultiplayer,
  pingMs,
  chat,
  nextCampaignTitle,
  onNextCampaign,
  onReplayMission,
  onCommand,
  onSendChat,
  onOpenCodex,
  onOpenTechTree,
  onExitToMenu,
}) => {
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderer2DRef = useRef<IsoRenderer>(new IsoRenderer());
  const renderer3DRef = useRef<Renderer3D | null>(null);
  const controllerRef = useRef<RTSInputController | null>(null);
  const snapshotRef = useRef<GameSnapshot>(snapshot);
  const fogRef = useRef<FogSnapshot | null>(snapshot.fog ?? null);
  const lastEventIdRef = useRef<number>(0);

  const cameraRef = useRef<CameraState>({
    worldX: map.width / 2,
    worldY: map.height / 2,
    zoom: 0.55,
    viewWidth: window.innerWidth,
    viewHeight: window.innerHeight,
  });

  const [selection, setSelection] = useState<SelectionSnapshot>({
    unitIds: [],
    buildingId: null,
    buildMode: null,
    attackMoveMode: false,
    patrolMode: false,
    garrisonMode: false,
    formation: 'line',
  });
  const [buildTab, setBuildTab] = useState<'economy' | 'military' | 'defense' | 'civic'>('economy');
  const [muted, setMuted] = useState(soundEngine.isMuted());
  const [musicOn, setMusicOn] = useState(soundEngine.isMusicEnabled());
  const [voicesOn, setVoicesOn] = useState(voiceEngine.isEnabled());
  const [edgePan, setEdgePan] = useState(true);
  const [wasdPan, setWasdPan] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false,
  );
  const [pendingDeleteBuilding, setPendingDeleteBuilding] = useState<BuildingState | null>(null);
  const [questsCollapsed, setQuestsCollapsed] = useState(false);
  const [dismissedDispatchId, setDismissedDispatchId] = useState<number>(0);
  const [toasts, setToasts] = useState<Array<{ id: number; text: string }>>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [, setMinimapTick] = useState(0);
  const gridHotkeyHandlerRef = useRef<(k: string) => boolean>(() => false);
  const onOpenTechTreeRef = useRef(onOpenTechTree);
  const onOpenCodexRef = useRef(onOpenCodex);
  onOpenTechTreeRef.current = onOpenTechTree;
  onOpenCodexRef.current = onOpenCodex;

  const addToast = (text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  };

  // Start dynamic Medieval Indian Raga soundtrack on entering match, stop cleanly on exit
  useEffect(() => {
    soundEngine.startMusic();
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      soundEngine.stopMusic();
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, []);

  // Sync incoming snapshot + play positional audio cues + update music combat tension!
  useEffect(() => {
    snapshotRef.current = snapshot;
    if (snapshot.fog) fogRef.current = snapshot.fog;
    controllerRef.current?.setGameData(map, snapshot, playerId);

    // Measure live combat intensity for dynamic soundtrack (peaceful Raga -> driving war drums!)
    let fightingCount = 0;
    for (const u of snapshot.units) {
      if (u.lastAttackTime !== undefined && snapshot.timeSec - u.lastAttackTime < 3.0) {
        fightingCount++;
      }
    }
    soundEngine.setCombatIntensity(Math.min(1, fightingCount / 6));

    for (const ev of snapshot.events) {
      if (ev.id <= lastEventIdRef.current) continue;
      lastEventIdRef.current = ev.id;
      if (ev.playerId !== undefined && ev.playerId !== playerId) continue;
      if (ev.sfx) {
        let pan = 0;
        if (ev.x !== undefined && ev.y !== undefined) {
          const dx = ev.x - cameraRef.current.worldX;
          const dy = ev.y - cameraRef.current.worldY;
          pan = Math.max(-0.85, Math.min(0.85, (dx - dy) * 0.06));
        }
        soundEngine.play(ev.sfx, pan);
      }
      if (ev.x !== undefined && ev.y !== undefined && (ev.kind === 'under_attack' || ev.kind === 'ability' || ev.kind === 'relic_captured')) {
        controllerRef.current?.setLastAlertPos(ev.x, ev.y);
      }
      if (ev.message) addToast(ev.message);
    }
  }, [snapshot, map, playerId]);

  // Center camera on player's starting Rajadhani once on mount
  useEffect(() => {
    const citadel = snapshot.buildings.find(
      (b) => b.ownerId === playerId && b.type === 'rajadhani',
    );
    if (citadel) {
      cameraRef.current.worldX = citadel.tileX + citadel.size * 0.5;
      cameraRef.current.worldY = citadel.tileY + citadel.size * 0.5;
    }
  }, [map, playerId]);

  // Setup Full Three.js WebGL2 PBR 3D World + Crisp Retina 2D Tactical Overlay 60 FPS loop!
  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    const hudCanvas = canvasRef.current;
    if (!glCanvas || !hudCanvas) return;
    const hudCtx = hudCanvas.getContext('2d');
    if (!hudCtx) return;

    let engine3d: Renderer3D | null = null;
    try {
      engine3d = new Renderer3D(glCanvas);
      renderer3DRef.current = engine3d;
    } catch (err) {
      console.warn('WebGL2 3D engine unavailable, falling back to 2D isometric renderer:', err);
      engine3d = null;
      renderer3DRef.current = null;
    }

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      hudCanvas.width = Math.floor(w * dpr);
      hudCanvas.height = Math.floor(h * dpr);
      hudCanvas.style.width = `${w}px`;
      hudCanvas.style.height = `${h}px`;
      hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      glCanvas.style.width = `${w}px`;
      glCanvas.style.height = `${h}px`;
      engine3d?.resize(w, h);
      cameraRef.current.viewWidth = w;
      cameraRef.current.viewHeight = h;
    };
    resize();
    window.addEventListener('resize', resize);

    const interactiveCanvas = engine3d ? glCanvas : hudCanvas;
    const ctrl = new RTSInputController(interactiveCanvas, cameraRef.current, {
      onCommand,
      onSelectionChange: setSelection,
      onOrderIndicator: (kind, x, y, targetId) => {
        if (engine3d) engine3d.pushOrderIndicator(kind, x, y);
        else renderer2DRef.current.pushOrderIndicator(kind, x, y, targetId);
      },
      onToast: addToast,
      onGridHotkey: (k) => gridHotkeyHandlerRef.current(k),
      onToggleTechTree: () => onOpenTechTreeRef.current(),
      onToggleCodex: () => onOpenCodexRef.current(),
      onRequestDeleteBuilding: (b) => setPendingDeleteBuilding(b),
      projectToScreen: engine3d ? engine3d.projectToScreen : undefined,
      unprojectToWorld: engine3d ? engine3d.unprojectToWorld : undefined,
    });
    ctrl.setGameData(map, snapshotRef.current, playerId);
    controllerRef.current = ctrl;

    let rafId = 0;
    let lastTs = performance.now();
    let miniAccum = 0;

    const frame = (ts: number) => {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      ctrl.updateCamera(dt);

      const hover = ctrl.hoverWorld;
      const buildPlacement =
        ctrl.buildMode && hover
          ? {
              buildingType: ctrl.buildMode,
              tileX: Math.floor(hover.x),
              tileY: Math.floor(hover.y),
              valid: ctrl.canPlaceAt(ctrl.buildMode, Math.floor(hover.x), Math.floor(hover.y)),
            }
          : null;

      const overlayState = {
        selectedUnitIds: ctrl.selectedUnitIds,
        selectedBuildingId: ctrl.selectedBuildingId,
        hoveredUnitId: ctrl.hoveredUnitId,
        hoveredBuildingId: ctrl.hoveredBuildingId,
        hoveredResourceId: ctrl.hoveredResourceId,
        dragBox: ctrl.dragBox,
        buildPlacement,
        wallLinePreview: ctrl.getWallLinePreview(),
        attackMoveMode: ctrl.attackMoveMode,
        patrolMode: ctrl.patrolMode,
        garrisonMode: ctrl.garrisonMode,
        hoverWorld: hover,
        mouseScreen: ctrl.mouseScreen,
      };

      if (engine3d) {
        engine3d.render(hudCtx, map, snapshotRef.current, playerId, cameraRef.current, overlayState, dt);
      } else {
        renderer2DRef.current.render(
          hudCtx,
          map,
          snapshotRef.current,
          playerId,
          cameraRef.current,
          overlayState,
          dt,
        );
      }

      miniAccum += dt;
      if (miniAccum > 0.16) {
        miniAccum = 0;
        setMinimapTick((n) => (n + 1) & 1023);
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      ctrl.dispose();
      controllerRef.current = null;
      if (engine3d) {
        engine3d.dispose();
        renderer3DRef.current = null;
      }
    };
  }, [map, playerId]);

  const me = useMemo(
    () => snapshot.players.find((p) => p.id === playerId),
    [snapshot.players, playerId],
  );
  const myCiv = me ? CIVILIZATIONS[me.civ] : CIVILIZATIONS.chola;

  const idleVillagerCount = useMemo(
    () =>
      snapshot.units.filter(
        (u) => u.ownerId === playerId && u.type === 'villager' && u.order.type === 'idle',
      ).length,
    [snapshot.units, playerId],
  );

  const idleMilitaryCount = useMemo(
    () =>
      snapshot.units.filter((u) => {
        if (u.ownerId !== playerId || u.order.type !== 'idle') return false;
        const def = UNITS[u.type];
        return !def.canGather && !def.canTrade && !def.isHerdable && !def.isHuntable;
      }).length,
    [snapshot.units, playerId],
  );

  const workerCounts = useMemo(() => {
    const counts = { food: 0, wood: 0, gold: 0, stone: 0 };
    for (const u of snapshot.units) {
      if (u.ownerId !== playerId || u.type !== 'villager') continue;
      if (u.order.type === 'gather' && u.lastGatherResource) {
        counts[u.lastGatherResource]++;
      }
    }
    return counts;
  }, [snapshot.units, playerId]);

  const selectedUnits = useMemo(
    () => snapshot.units.filter((u) => selection.unitIds.includes(u.id)),
    [snapshot.units, selection.unitIds],
  );

  const selectedBuilding = useMemo(
    () =>
      selection.buildingId !== null
        ? snapshot.buildings.find((b) => b.id === selection.buildingId) ?? null
        : null,
    [snapshot.buildings, selection.buildingId],
  );

  const hasSelectedVillager = selectedUnits.some(
    (u) => u.ownerId === playerId && UNITS[u.type].canBuild,
  );
  const selectedMilitary = selectedUnits.filter(
    (u) => u.ownerId === playerId && !UNITS[u.type].canGather && UNITS[u.type].ability,
  );
  const activeAbilityId = selectedMilitary[0] ? UNITS[selectedMilitary[0].type].ability : undefined;
  const activeAbility = activeAbilityId ? ABILITIES[activeAbilityId] : undefined;
  const abilityReadyIn =
    me && activeAbilityId
      ? Math.max(0, Math.ceil((me.abilityCooldowns[activeAbilityId] ?? 0) - snapshot.timeSec))
      : 0;

  const canAfford = (cost: ResourceStock) =>
    !!me &&
    me.resources.food >= cost.food &&
    me.resources.wood >= cost.wood &&
    me.resources.gold >= cost.gold &&
    me.resources.stone >= cost.stone;

  const fmtCost = (c: ResourceStock) => {
    const parts: string[] = [];
    if (c.food > 0) parts.push(`${c.food}F`);
    if (c.wood > 0) parts.push(`${c.wood}W`);
    if (c.gold > 0) parts.push(`${c.gold}G`);
    if (c.stone > 0) parts.push(`${c.stone}S`);
    return parts.join(' ');
  };

  const fmtClock = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const getDiscountedBuildingCost = (type: BuildingTypeId): ResourceStock => {
    const def = BUILDINGS[type];
    let mult = 1;
    if (type === 'baoli') mult *= 1 - myCiv.bonuses.eriCostDiscount;
    if (type === 'bandar') mult *= 1 - myCiv.bonuses.dockDiscount;
    if (def.isFortification) mult *= 1 - myCiv.bonuses.fortificationDiscount;
    return {
      food: Math.round(def.cost.food * mult),
      wood: Math.round(def.cost.wood * mult),
      gold: Math.round(def.cost.gold * mult),
      stone: Math.round(def.cost.stone * mult),
    };
  };

  const getCivBuildingLabel = (type: BuildingTypeId): string => {
    if (type === 'castle') return myCiv.castleName;
    if (type === 'mandir') return myCiv.templeName;
    if (type === 'wonder') return myCiv.wonderName;
    return BUILDINGS[type].name;
  };

  const getDiscountedUnitCost = (type: UnitTypeId): ResourceStock => {
    const def = UNITS[type];
    const mult = myCiv.bonuses.unitCostMultiplier;
    return {
      food: Math.round(def.cost.food * mult),
      wood: Math.round(def.cost.wood * mult),
      gold: Math.round(def.cost.gold * mult),
      stone: Math.round(def.cost.stone * mult),
    };
  };

  const getDiscountedTechCost = (techId: TechId): ResourceStock => {
    const def = TECHS[techId];
    const mult = def.isKarkhanaTech ? 1 - myCiv.bonuses.karkhanaTechDiscount : 1;
    return {
      food: Math.round(def.cost.food * mult),
      wood: Math.round(def.cost.wood * mult),
      gold: Math.round(def.cost.gold * mult),
      stone: Math.round(def.cost.stone * mult),
    };
  };

  // Bind live AoE II:DE Grid Hotkeys (Q W E R / A S D F / Z X C V / T / B / G) to the active command deck!
  const visibleBuildItems = BUILDING_LIST.filter(
    (b) => b.category === buildTab && (!me || isBuildingAvailableForCiv(me.civ, b.id)),
  );
  gridHotkeyHandlerRef.current = (k: string): boolean => {
    if (wasdPan && (k === 'w' || k === 'a' || k === 's' || k === 'd')) return false;

    // 1. Villager Build Deck (Z/X/C/V switch tabs, Q W E R A S D F pick building, T garrisons!)
    if (hasSelectedVillager) {
      if (k === 'z') {
        setBuildTab('economy');
        soundEngine.play('click');
        return true;
      }
      if (k === 'x') {
        setBuildTab('military');
        soundEngine.play('click');
        return true;
      }
      if (k === 'c') {
        setBuildTab('defense');
        soundEngine.play('click');
        return true;
      }
      if (k === 'v') {
        setBuildTab('civic');
        soundEngine.play('click');
        return true;
      }
      if (k === 't') {
        controllerRef.current?.setGarrisonMode(true);
        return true;
      }
      const idx = GRID_KEYS.slice(0, 8).findIndex((gk) => gk.toLowerCase() === k);
      if (idx >= 0 && idx < visibleBuildItems.length) {
        const b = visibleBuildItems[idx];
        const locked = (me?.era ?? 1) < b.era;
        const cost = getDiscountedBuildingCost(b.id);
        if (locked || !canAfford(cost)) {
          soundEngine.play('denied');
          addToast(locked ? `${b.name} unlocks in Era ${b.era}.` : `Not enough resources for ${b.name}.`);
          return true;
        }
        controllerRef.current?.setBuildMode(b.id);
        soundEngine.play('click');
        return true;
      }
      return false;
    }

    // 2. Military Command Deck (A Attack-Move, Z Patrol, S Stop, F Hold, T Garrison, Q Ability, W/E/R/D Formations!)
    if (selectedUnits.length > 0 && !selectedUnits.every((u) => UNITS[u.type].isHerdable)) {
      if (k === 'a') {
        controllerRef.current?.setAttackMoveMode(true);
        return true;
      }
      if (k === 'z') {
        controllerRef.current?.setPatrolMode(true);
        return true;
      }
      if (k === 't') {
        controllerRef.current?.setGarrisonMode(true);
        return true;
      }
      if (k === 'q' && activeAbility) {
        controllerRef.current?.triggerSelectedAbility();
        return true;
      }
      if (k === 'f' || k === 'g') {
        onCommand({ type: 'stop', unitIds: selection.unitIds, hold: true });
        return true;
      }
      if (k === 's') {
        onCommand({ type: 'stop', unitIds: selection.unitIds });
        return true;
      }
      if (k === 'w') {
        controllerRef.current?.setFormation('line');
        return true;
      }
      if (k === 'e') {
        controllerRef.current?.setFormation('box');
        return true;
      }
      if (k === 'r') {
        controllerRef.current?.setFormation('staggered');
        return true;
      }
      if (k === 'd') {
        controllerRef.current?.setFormation('wedge');
        return true;
      }
      return false;
    }

    // 3. Selected Production / Civic / Defense Building Deck (Q W E R A S D F Grid + B Bell + G/U Ungarrison!)
    if (selectedBuilding && selectedUnits.length === 0 && selectedBuilding.ownerId === playerId && selectedBuilding.built) {
      const b = selectedBuilding;
      const bDef = BUILDINGS[b.type];
      if (k === 'b' && b.type === 'rajadhani') {
        onCommand({ type: 'ring_town_bell', buildingId: b.id });
        soundEngine.play('bell');
        return true;
      }
      if ((k === 'u' || k === 'g') && (bDef.garrisonCapacity ?? 0) > 0 && b.garrisonedCount > 0) {
        onCommand({ type: 'ungarrison', buildingId: b.id });
        soundEngine.play('click');
        return true;
      }

      const actions: Array<() => void> = [];
      for (const uid of bDef.trains ?? []) {
        const uDef = UNITS[uid];
        if (me && !isUnitAvailableForCiv(me.civ, uid)) continue;
        actions.push(() => {
          const locked = (me?.era ?? 1) < uDef.era;
          const cost = getDiscountedUnitCost(uid);
          if (locked || !canAfford(cost)) {
            soundEngine.play('denied');
            return;
          }
          onCommand({ type: 'train', buildingId: b.id, unitType: uid });
        });
      }
      const nextEra = me && me.era < 4 ? ((me.era + 1) as EraNumber) : null;
      if (bDef.canAdvanceEra && nextEra) {
        actions.push(() => {
          if (!canAfford(ERAS[nextEra].cost)) {
            soundEngine.play('denied');
            return;
          }
          onCommand({ type: 'advance_era', buildingId: b.id });
        });
      }
      for (const tid of bDef.researches ?? []) {
        if (me && !isTechAvailableForCiv(me.civ, tid)) continue;
        if (me?.techs.includes(tid)) continue;
        const tDef = TECHS[tid];
        actions.push(() => {
          const missingReq = tDef.requires && !me?.techs.includes(tDef.requires);
          const locked = (me?.era ?? 1) < tDef.era || missingReq;
          const cost = getDiscountedTechCost(tid);
          if (locked || !canAfford(cost)) {
            soundEngine.play('denied');
            return;
          }
          onCommand({ type: 'research', buildingId: b.id, techId: tid });
        });
      }

      const idx = GRID_KEYS.findIndex((gk) => gk.toLowerCase() === k);
      if (idx >= 0 && idx < actions.length) {
        actions[idx]();
        return true;
      }
    }
    return false;
  };

  return (
    <div
      className={`game-viewport ${selection.attackMoveMode ? 'cursor-attack' : ''} ${
        selection.buildMode ? 'cursor-build' : ''
      }`}
    >
      <canvas ref={glCanvasRef} className="game-canvas" />
      <canvas
        ref={canvasRef}
        className="game-canvas"
        style={{ pointerEvents: 'none', background: 'transparent' }}
      />

      {/* TOP HUD RESOURCE & STATUS BAR */}
      <div className="hud-topbar">
        <div className="hud-resources">
          <div className="res-pill food" title="Anna (Food): Rice/millet farms, orchards & cattle">
            <ResourceIcon type="food" />
            <strong>{Math.floor(me?.resources.food ?? 0)}</strong>
            <span className="res-label">Anna</span>
            {workerCounts.food > 0 && <span className="worker-pip">{workerCounts.food}</span>}
          </div>
          <div className="res-pill wood" title="Kashtha (Wood): Teak, sal & bamboo">
            <ResourceIcon type="wood" />
            <strong>{Math.floor(me?.resources.wood ?? 0)}</strong>
            <span className="res-label">Wood</span>
            {workerCounts.wood > 0 && <span className="worker-pip">{workerCounts.wood}</span>}
          </div>
          <div className="res-pill gold" title="Suvarna (Gold): Mines, Ayyavole guilds, Bazaar & Chauth">
            <ResourceIcon type="gold" />
            <strong>{Math.floor(me?.resources.gold ?? 0)}</strong>
            <span className="res-label">Gold</span>
            {workerCounts.gold > 0 && <span className="worker-pip">{workerCounts.gold}</span>}
          </div>
          <div className="res-pill stone" title="Shila (Stone): Sandstone & granite for Durga forts">
            <ResourceIcon type="stone" />
            <strong>{Math.floor(me?.resources.stone ?? 0)}</strong>
            <span className="res-label">Stone</span>
            {workerCounts.stone > 0 && <span className="worker-pip">{workerCounts.stone}</span>}
          </div>
          <div
            className={`res-pill pop ${(me?.pop ?? 0) >= (me?.popCap ?? 1) ? 'capped' : ''}`}
            title="Population / Capacity (Build Grama Houses to increase)"
          >
            <ResourceIcon type="pop" />
            <strong>
              {me?.pop ?? 0}/{me?.popCap ?? 0}
            </strong>
          </div>
        </div>

        <div className="hud-center-meta">
          <span className="civ-tag" style={{ borderColor: me?.color }}>
            <span className="color-dot" style={{ background: me?.color }} />
            {myCiv.name}
          </span>
          <span className="era-tag" title={`${ERAS[me?.era ?? 1].name} (${ERAS[me?.era ?? 1].period})`}>
            Era {['I', 'II', 'III', 'IV'][(me?.era ?? 1) - 1]}
            <span className="era-full-name"> · {ERAS[me?.era ?? 1].name.replace(' Era', '')}</span>
          </span>
          <span className="clock-tag">
            {fmtClock(snapshot.timeSec)} · {snapshot.pace === 'blitz' ? 'Blitz' : 'Classic'}
            {isMultiplayer && pingMs !== undefined ? ` · ${pingMs}ms` : ''}
          </span>
        </div>

        <div className="hud-top-buttons">
          <button
            className={`hud-btn ${idleVillagerCount > 0 ? 'pulse-gold' : ''}`}
            title="Cycle Idle Kisan Villager (Hotkey: .)"
            onClick={() => controllerRef.current?.cycleIdleVillager()}
          >
            Idle:{idleVillagerCount}
          </button>
          <button
            className={`hud-btn ${idleMilitaryCount > 0 ? 'active-green' : ''}`}
            title="Cycle Idle Military Unit (Hotkey: ,)"
            onClick={() => controllerRef.current?.cycleIdleMilitary()}
          >
            Army:{idleMilitaryCount}
          </button>
          <button
            className={`hud-btn ${me?.autoReseedFarms ? 'active-green' : ''}`}
            title="Modern QoL: Automatically reseed depleted Khet farms (45 Wood)"
            onClick={() =>
              onCommand({ type: 'toggle_auto_reseed', enabled: !(me?.autoReseedFarms ?? true) })
            }
          >
            🌾{me?.autoReseedFarms ? 'ON' : 'OFF'}
          </button>
          <button
            className={`hud-btn ${wasdPan ? 'active-green' : ''}`}
            title={
              wasdPan
                ? 'WASD pans camera (click to switch to full Classic RTS Grid Hotkeys)'
                : 'Full Classic RTS Grid Hotkeys active (Arrow keys / Middle-drag pan; click to enable WASD pan)'
            }
            onClick={() => {
              const next = !wasdPan;
              setWasdPan(next);
              if (controllerRef.current) controllerRef.current.wasdPanEnabled = next;
            }}
          >
            {wasdPan ? 'WASD' : 'Grid Keys'}
          </button>
          <button
            className={`hud-btn ${edgePan ? 'active-green' : ''}`}
            title="Toggle smooth mouse-to-edge-of-screen camera panning"
            onClick={() => {
              const next = !edgePan;
              setEdgePan(next);
              if (controllerRef.current) controllerRef.current.edgePanEnabled = next;
            }}
          >
            Edge
          </button>
          <button
            className={`hud-btn ${isFullscreen ? 'active-green' : ''}`}
            title="Toggle Fullscreen for seamless browser edge-of-screen panning"
            onClick={() => {
              if (!document.fullscreenElement) {
                document.documentElement.requestFullscreen?.().catch(() => {
                  addToast('Fullscreen was blocked by the browser.');
                });
              } else {
                document.exitFullscreen?.().catch(() => {});
              }
            }}
          >
            ⛶
          </button>
          <button
            className={`hud-btn ${voicesOn && !muted ? 'active-green' : ''}`}
            title="Toggle Unit Voice Responses (Kisans, Warriors, Monks, Cavalry)"
            onClick={() => {
              const next = !voicesOn;
              setVoicesOn(next);
              voiceEngine.setEnabled(next);
            }}
          >
            {voicesOn ? '🗣' : '🔇🗣'}
          </button>
          <button
            className={`hud-btn ${musicOn && !muted ? 'active-green' : ''}`}
            title="Toggle Dynamic Indian Raga Soundtrack"
            onClick={() => {
              const next = !musicOn;
              setMusicOn(next);
              soundEngine.setMusicEnabled(next);
            }}
          >
            {musicOn ? '🎵' : '🔇🎵'}
          </button>
          <button
            className="hud-btn"
            title="Toggle All Sound"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              soundEngine.setMuted(next);
            }}
          >
            {muted ? '🔇' : '🔊'}
          </button>
          <button
            className="hud-btn"
            title="Open Civilization Tech Tree (Hotkey: F5)"
            onClick={onOpenTechTree}
          >
            Tech
          </button>
          <button
            className="hud-btn"
            title="Open Historical Codex (Hotkey: F1)"
            onClick={onOpenCodex}
          >
            Codex
          </button>
          {isMultiplayer && (
            <button className="hud-btn" onClick={() => setChatOpen((v) => !v)}>
              💬
            </button>
          )}
          <button
            className="hud-btn danger"
            onClick={() => {
              if (window.confirm('Resign and view match stats, or exit to menu?')) {
                onCommand({ type: 'resign' });
              }
            }}
          >
            Resign
          </button>
          <button className="hud-btn" onClick={onExitToMenu}>
            Menu
          </button>
        </div>
      </div>

      {/* SCENARIO OBJECTIVE RIBBON (for classic non-quest scenarios) */}
      {snapshot.scenarioObjective && (!snapshot.campaignQuests || snapshot.campaignQuests.length === 0) && (
        <div className="objective-banner">
          <strong>Objective:</strong> {snapshot.scenarioObjective}
        </div>
      )}

      {/* AOE-STYLE CAMPAIGN NARRATOR DISPATCH BANNER */}
      {snapshot.campaignDispatch &&
        snapshot.campaignDispatch.id !== dismissedDispatchId &&
        snapshot.timeSec - snapshot.campaignDispatch.createdAt < 13 && (
          <div className={`campaign-dispatch tone-${snapshot.campaignDispatch.tone}`}>
            <div className="dispatch-head">
              <div>
                <strong>♛ {snapshot.campaignDispatch.speaker}</strong>{' '}
                <span className="tiny muted">· {snapshot.campaignDispatch.role}</span>
              </div>
              <button
                className="dispatch-close"
                title="Dismiss chronicle dispatch"
                onClick={() => setDismissedDispatchId(snapshot.campaignDispatch!.id)}
              >
                ✕
              </button>
            </div>
            <p className="dispatch-text">{snapshot.campaignDispatch.text}</p>
          </div>
        )}

      {/* LIVE CAMPAIGN QUEST TRACKER PANEL (TOP-RIGHT) */}
      {snapshot.campaignQuests && snapshot.campaignQuests.length > 0 && (() => {
        const reqQuests = snapshot.campaignQuests.filter((q) => !q.optional);
        const reqDone = reqQuests.filter((q) => q.completed).length;
        const activeFocusId = snapshot.campaignQuests.find((q) => !q.completed && !q.optional)?.id;
        return (
          <aside className={`quest-tracker ${questsCollapsed ? 'collapsed' : ''}`}>
            <button
              className="quest-tracker-header"
              onClick={() => setQuestsCollapsed((v) => !v)}
            >
              <span>
                📜 <strong>{snapshot.campaignTitle ?? 'Campaign Quests'}</strong>
              </span>
              <span className="quest-summary-pill">
                {reqDone}/{reqQuests.length} {questsCollapsed ? '▸' : '▾'}
              </span>
            </button>
            {!questsCollapsed && (
              <div className="quest-tracker-list">
                {snapshot.campaignQuests.map((q) => {
                  const pct = Math.max(0, Math.min(100, (q.current / Math.max(1, q.target)) * 100));
                  const isFocus = q.id === activeFocusId;
                  return (
                    <div
                      key={q.id}
                      className={`quest-row ${q.completed ? 'done' : isFocus ? 'focus' : ''} ${q.optional ? 'optional' : ''}`}
                    >
                      <div className="quest-row-head">
                        <span className="quest-check">{q.completed ? '✓' : q.optional ? '★' : '◆'}</span>
                        <span className="quest-title">{q.title}</span>
                        <span className="quest-progress-txt">
                          {q.completed
                            ? 'Done'
                            : `${q.current}/${q.target}${q.unitLabel ? ` ${q.unitLabel}` : ''}`}
                        </span>
                      </div>
                      {!q.completed && (
                        <>
                          <div className="quest-bar">
                            <div className="quest-bar-fill" style={{ width: `${pct}%` }} />
                          </div>
                          {isFocus && q.hint && (
                            <div className="quest-hint">💡 {q.hint}</div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </aside>
        );
      })()}

      {/* WONDER VICTORY COUNTDOWN BANNER */}
      {snapshot.wonderCountdown && (() => {
        const wc = snapshot.wonderCountdown;
        const isFriendlyWonder = me ? wc.team === me.team : false;
        return (
          <div className={`wonder-banner ${isFriendlyWonder ? 'friendly' : 'hostile'}`}>
            <span>🏛</span>
            <strong>{wc.playerName}’s {wc.wonderName}</strong>
            <span>
              {isFriendlyWonder
                ? `stands! Defend for Wonder Victory:`
                : `stands! Destroy it before Wonder Victory:`}
            </span>
            <span className="wonder-timer">{fmtClock(wc.secondsLeft)}</span>
          </div>
        );
      })()}

      {/* TOAST ALERTS */}
      <div className="toast-stack">
        {toasts.map((t) => (
          <div key={t.id} className="toast-item">
            {t.text}
          </div>
        ))}
      </div>

      {/* LIVE MULTIPLAYER CHAT DRAWER */}
      {isMultiplayer && chatOpen && (
        <div className="ingame-chat">
          <div className="chat-log">
            {chat.slice(-15).map((c, i) => (
              <div key={i} className="chat-line">
                <strong style={{ color: c.senderColor }}>{c.senderName}: </strong>
                {c.text}
              </div>
            ))}
          </div>
          <form
            className="chat-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!chatInput.trim()) return;
              onSendChat?.(chatInput);
              setChatInput('');
            }}
          >
            <input
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder="Chat with players..."
            />
            <button type="submit" className="btn-small">
              Send
            </button>
          </form>
        </div>
      )}

      {/* BOTTOM COMMAND DECK */}
      <div className="hud-bottom">
        {/* LEFT: MINIMAP + QUICK JUMP */}
        <div className="hud-minimap-box">
          <Minimap
            map={map}
            snapshot={snapshot}
            fog={fogRef.current}
            camera={cameraRef.current}
            onPanTo={(wx, wy) => {
              cameraRef.current.worldX = wx;
              cameraRef.current.worldY = wy;
              clampCamera(cameraRef.current, map.width, map.height);
            }}
            onRightClickMap={(wx, wy) => {
              if (selection.unitIds.length > 0) {
                onCommand({
                  type: 'move',
                  unitIds: selection.unitIds,
                  x: wx,
                  y: wy,
                  attackMove: selection.attackMoveMode,
                });
                const kind = selection.attackMoveMode ? 'attack_move' : 'move';
                if (renderer3DRef.current) renderer3DRef.current.pushOrderIndicator(kind, wx, wy);
                else renderer2DRef.current.pushOrderIndicator(kind, wx, wy);
              }
            }}
          />
          <div className="minimap-shortcuts">
            <button
              className="btn-small"
              title="Jump to Rajadhani Citadel (H)"
              onClick={() => controllerRef.current?.focusCitadel()}
            >
              Citadel (H)
            </button>
            <button
              className="btn-small"
              title="Find Idle Kisan (.)"
              onClick={() => controllerRef.current?.cycleIdleVillager()}
            >
              Idle (.)
            </button>
          </div>
        </div>

        {/* CENTER: SELECTION INSPECTOR */}
        <div className="hud-inspector">
          {selectedUnits.length === 1 && (() => {
            const u = selectedUnits[0];
            const def = UNITS[u.type];
            const isOwnUnit = u.ownerId === playerId;
            const isGatherer = isOwnUnit && !!(def.canGather || def.isFishGatherer);
            const ownerPlayer = snapshot.players.find((p) => p.id === u.ownerId);
            const carryCap = def.isFishGatherer
              ? 18
              : ownerPlayer?.techs.includes('ayyavole_guilds')
                ? 16
                : 12;
            const carried = Math.min(carryCap, Math.floor(u.carryAmount + 0.001));
            const carryRes = u.carryAmount >= 0.05 && u.carryType ? u.carryType : u.lastGatherResource;
            const resLabels: Record<'food' | 'wood' | 'gold' | 'stone', string> = {
              food: 'Anna (Food)',
              wood: 'Kashtha (Wood)',
              gold: 'Suvarna (Gold)',
              stone: 'Shila (Stone)',
            };
            const unitDisplayName = u.heroName
              ? `♛ ${u.heroName}`
              : u.type === 'villager' && u.gender === 'female'
                ? 'Kisan (Female)'
                : def.name;
            const statusLabel =
              u.animState === 'gather'
                ? isOwnUnit
                  ? `Harvesting ${u.lastGatherResource ?? 'resource'}`
                  : 'Working'
                : u.animState === 'build'
                  ? 'Constructing'
                  : u.animState === 'attack'
                    ? 'In Combat'
                    : u.animState === 'move'
                      ? isOwnUnit && u.returningToDropoff
                        ? 'Delivering Cargo'
                        : 'Marching'
                      : 'Idle';
            return (
              <div className="inspector-single">
                <div className="inspector-title">
                  <span className="portrait-badge">
                    <UnitEmblem type={u.type} size={22} />
                    <strong>{unitDisplayName}</strong>
                  </span>
                  <span className="pill">{statusLabel}</span>
                </div>
                <div className="hp-bar-lg">
                  <div
                    className="hp-fill"
                    style={{ width: `${Math.max(0, (u.hp / u.maxHp) * 100)}%` }}
                  />
                  <span>
                    {Math.ceil(u.hp)} / {u.maxHp} HP
                  </span>
                </div>
                {isGatherer && (
                  <div className={`carry-bar-lg ${carryRes && u.carryAmount >= 0.05 ? `carry-${carryRes}` : 'carry-empty'}`}>
                    <div
                      className="carry-fill"
                      style={{ width: `${Math.max(0, Math.min(100, (u.carryAmount / carryCap) * 100))}%` }}
                    />
                    <span className="carry-text">
                      {carryRes && <ResourceIcon type={carryRes} size={13} />}
                      <span>
                        {u.carryAmount >= 0.05 && u.carryType
                          ? `Carrying ${resLabels[u.carryType]}: ${carried} / ${carryCap}`
                          : carryRes && u.animState === 'gather'
                            ? `Gathering ${resLabels[carryRes]}: ${carried} / ${carryCap}`
                            : `Satchel Empty: 0 / ${carryCap}`}
                      </span>
                    </span>
                  </div>
                )}
                <div className="stat-chips">
                  <span>ATK {def.attack}</span>
                  <span>ARM {def.meleeArmor}/{def.pierceArmor}</span>
                  <span>RNG {def.range}</span>
                  <span>SPD {def.speed}</span>
                </div>
                <p className="tiny muted">{def.description}</p>
              </div>
            );
          })()}

          {selectedUnits.length > 1 && (() => {
            const carriedTotals = { food: 0, wood: 0, gold: 0, stone: 0 };
            for (const su of selectedUnits) {
              if (su.carryAmount >= 1 && su.carryType) {
                carriedTotals[su.carryType] += Math.floor(su.carryAmount);
              }
            }
            const carrySummaryParts: string[] = [];
            if (carriedTotals.food > 0) carrySummaryParts.push(`${carriedTotals.food} Food`);
            if (carriedTotals.wood > 0) carrySummaryParts.push(`${carriedTotals.wood} Wood`);
            if (carriedTotals.gold > 0) carrySummaryParts.push(`${carriedTotals.gold} Gold`);
            if (carriedTotals.stone > 0) carrySummaryParts.push(`${carriedTotals.stone} Stone`);
            const resShort: Record<'food' | 'wood' | 'gold' | 'stone', string> = {
              food: 'F',
              wood: 'W',
              gold: 'G',
              stone: 'S',
            };
            return (
              <div className="inspector-multi">
                <div className="inspector-title">
                  <strong>Selected Army ({selectedUnits.length})</strong>
                  {carrySummaryParts.length > 0 ? (
                    <span className="pill gold-chip">Carrying: {carrySummaryParts.join(' · ')}</span>
                  ) : (
                    <span className="muted tiny">Ctrl+1..9 to bind group · Double-click same type</span>
                  )}
                </div>
                <div className="unit-chip-grid">
                  {selectedUnits.slice(0, 20).map((u) => {
                    const carryAmt = u.carryAmount >= 1 && u.carryType ? Math.floor(u.carryAmount) : 0;
                    return (
                      <button
                        key={u.id}
                        className="unit-mini-chip"
                        onClick={() => controllerRef.current?.selectUnits([u.id])}
                      >
                        <span className="mini-chip-row">
                          <UnitEmblem type={u.type} size={13} />
                          <span>{UNITS[u.type].name.split(' ')[0]}</span>
                          {carryAmt > 0 && u.carryType && (
                            <span className={`mini-carry-badge carry-${u.carryType}`}>
                              {carryAmt}{resShort[u.carryType]}
                            </span>
                          )}
                        </span>
                        <div className="mini-hp">
                          <div style={{ width: `${(u.hp / u.maxHp) * 100}%` }} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {selectedBuilding && selectedUnits.length === 0 && (() => {
            const b = selectedBuilding;
            const def = BUILDINGS[b.type];
            const bOwner = snapshot.players.find((p) => p.id === b.ownerId);
            const bCiv = bOwner ? CIVILIZATIONS[bOwner.civ] : myCiv;
            const displayName =
              b.type === 'castle'
                ? bCiv.castleName
                : b.type === 'mandir'
                  ? bCiv.templeName
                  : b.type === 'wonder'
                    ? bCiv.wonderName
                    : def.name;
            const displaySub = b.type === 'wonder' ? bCiv.wonderSubtitle : def.subtitle;
            return (
              <div className="inspector-single">
                <div className="inspector-title">
                  <strong>{displayName}</strong>
                  <span className="pill">{displaySub}</span>
                </div>
                <div className="hp-bar-lg">
                  <div
                    className="hp-fill"
                    style={{ width: `${Math.max(0, (b.hp / b.maxHp) * 100)}%` }}
                  />
                  <span>
                    {Math.ceil(b.hp)} / {b.maxHp} HP {!b.built ? `(${Math.round(b.buildProgress * 100)}%)` : ''}
                  </span>
                </div>
                {b.garrisonedRelics > 0 && (
                  <div className="gold-text tiny">
                    Relics Enshrined: {b.garrisonedRelics} (+{(b.garrisonedRelics * 1.8).toFixed(1)} Gold/s)
                  </div>
                )}
                {(def.garrisonCapacity ?? 0) > 0 && b.built && (
                  <div className="stat-chips" style={{ marginTop: 4 }}>
                    <span className="gold-chip">
                      🛡 Garrisoned: {b.garrisonedCount} / {def.garrisonCapacity}
                    </span>
                    {b.garrisonedCount > 0 && (
                      <span>+{Math.min(def.isCastle ? 8 : 6, Math.ceil(b.garrisonedCount * 0.65))} Bonus Arrows</span>
                    )}
                    {b.townBellActive && <span style={{ color: '#ffb84d' }}>🔔 Town Bell Active</span>}
                  </div>
                )}
                {b.ownerId === playerId && b.garrisonedPreview && b.garrisonedPreview.length > 0 && (
                  <div className="garrison-panel">
                    <div className="garrison-panel-head">
                      <span className="tiny muted">Click a unit tile to ungarrison individually:</span>
                      <button
                        className="garrison-all-mini"
                        onClick={() => {
                          onCommand({ type: 'ungarrison', buildingId: b.id });
                          soundEngine.play('click');
                        }}
                      >
                        Ungarrison All [G]
                      </button>
                    </div>
                    <div className="garrison-tile-grid">
                      {b.garrisonedPreview.map((gu) => (
                        <button
                          key={gu.id}
                          className="garrison-unit-tile"
                          title={`Click to ungarrison ${gu.heroName ?? (gu.type === 'villager' && gu.gender === 'female' ? 'Kisan (Female)' : UNITS[gu.type].name)} (${Math.ceil(gu.hp)}/${gu.maxHp} HP)`}
                          onClick={() => {
                            onCommand({
                              type: 'ungarrison_unit',
                              buildingId: b.id,
                              unitId: gu.id,
                            });
                            soundEngine.play('click');
                          }}
                        >
                          <span className="garrison-tile-top">
                            <UnitEmblem type={gu.type} size={13} />
                            <span>
                              {gu.heroName
                                ? gu.heroName.split(' ')[0]
                                : gu.type === 'villager' && gu.gender === 'female'
                                  ? 'Kisani'
                                  : UNITS[gu.type].name.split(' ')[0]}
                            </span>
                          </span>
                          <div className="mini-hp">
                            <div style={{ width: `${Math.max(4, (gu.hp / Math.max(1, gu.maxHp)) * 100)}%` }} />
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {b.queue.length > 0 && (() => {
                  const activeItem = b.queue[0];
                  const activePct = Math.max(
                    0,
                    Math.min(100, Math.round((activeItem.progress / Math.max(0.01, activeItem.duration)) * 100)),
                  );
                  const activeName =
                    activeItem.kind === 'unit'
                      ? UNITS[activeItem.id as UnitTypeId].name
                      : activeItem.kind === 'tech'
                        ? TECHS[activeItem.id as TechId].name
                        : ERAS[Number(activeItem.id.replace('era_', '')) as EraNumber]?.name ?? 'Advancing Era';
                  const activeVerb =
                    activeItem.kind === 'unit'
                      ? 'Training'
                      : activeItem.kind === 'tech'
                        ? 'Researching'
                        : 'Advancing';
                  return (
                    <div className="prod-queue-box">
                      <div className="prod-progress-bar">
                        <div className="prod-progress-fill" style={{ width: `${activePct}%` }} />
                        <span className="prod-progress-label">
                          {activeItem.kind === 'unit' && (
                            <UnitEmblem type={activeItem.id as UnitTypeId} size={13} />
                          )}
                          <span>
                            {activeVerb} <strong>{activeName}</strong> · {activePct}%
                          </span>
                        </span>
                      </div>
                      <div className="queue-strip">
                        {b.queue.map((q, idx) => {
                          const qPct =
                            idx === 0
                              ? activePct
                              : 0;
                          return (
                            <button
                              key={idx}
                              className={`queue-pill ${idx === 0 ? 'queue-active' : ''}`}
                              title="Click to cancel & refund"
                              onClick={() =>
                                onCommand({ type: 'cancel_queue', buildingId: b.id, index: idx })
                              }
                            >
                              {idx === 0 && (
                                <span
                                  className="queue-pill-bg"
                                  style={{ width: `${qPct}%` }}
                                />
                              )}
                              <span className="queue-pill-txt">
                                {q.kind === 'unit'
                                  ? UNITS[q.id as UnitTypeId].name
                                  : q.kind === 'tech'
                                    ? TECHS[q.id as TechId].name
                                    : `Era ${q.id.replace('era_', '')}`}
                                {idx === 0 ? ` ${qPct}%` : ''}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}
                <p className="tiny muted">{def.description}</p>
              </div>
            );
          })()}

          {selectedUnits.length === 0 && !selectedBuilding && (
            <div className="inspector-empty">
              <strong>Classic RTS Controls &amp; Hotkeys</strong>
              <p className="tiny muted">
                <strong>Q W E R / A S D F</strong> Build, Train &amp; Research Grid · <strong>Z</strong> Patrol ·{' '}
                <strong>A</strong> Attack-Move · <strong>Shift+Right-Click / T</strong> Garrison · <strong>B</strong> Town Bell ·{' '}
                <strong>G/U</strong> Ungarrison · <strong>H</strong> Citadel · <strong>.</strong> Idle Kisan ·{' '}
                <strong>,</strong> Idle Army · <strong>Space</strong> Last Alert · <strong>F5</strong> Tech Tree!
              </p>
            </div>
          )}
        </div>

        {/* RIGHT: CONTEXTUAL COMMAND DECK */}
        <div className="hud-actions">
          {/* VILLAGER BUILD PALETTE */}
          {hasSelectedVillager && (
            <div className="build-deck">
              <div className="deck-tabs">
                {(
                  [
                    ['economy', 'Economy', 'Z'],
                    ['military', 'Military', 'X'],
                    ['defense', 'Defense', 'C'],
                    ['civic', 'Civic', 'V'],
                  ] as const
                ).map(([cat, label, key]) => (
                  <button
                    key={cat}
                    className={`mini-tab ${buildTab === cat ? 'active' : ''}`}
                    onClick={() => setBuildTab(cat)}
                  >
                    {label} <span className="hotkey-inline">[{key}]</span>
                  </button>
                ))}
                <button
                  className={`mini-tab ${selection.garrisonMode ? 'active' : ''}`}
                  title="Garrison selected Kisans into a Rajadhani or Burj (Hotkey: T)"
                  onClick={() => controllerRef.current?.setGarrisonMode(true)}
                >
                  Garrison <span className="hotkey-inline">[T]</span>
                </button>
                {selection.buildMode && (
                  <button
                    className="mini-tab danger"
                    onClick={() => controllerRef.current?.setBuildMode(null)}
                  >
                    Cancel [Esc]
                  </button>
                )}
              </div>
              <div className="action-grid">
                {visibleBuildItems.map((b, idx) => {
                  const locked = (me?.era ?? 1) < b.era;
                  const cost = getDiscountedBuildingCost(b.id);
                  const affordable = canAfford(cost);
                  const hk = GRID_KEYS[idx];
                  const label = getCivBuildingLabel(b.id);
                  return (
                    <button
                      key={b.id}
                      className={`cmd-btn ${selection.buildMode === b.id ? 'selected' : ''} ${b.isWonder || b.isCastle ? 'unique-btn' : ''}`}
                      disabled={locked || !affordable}
                      title={`${label} [${hk}] (${b.subtitle}) — ${b.description}${b.id === 'wall' ? ' (Click & Drag to build a continuous wall!)' : ''}`}
                      onClick={() => controllerRef.current?.setBuildMode(b.id)}
                    >
                      {hk && <span className="hotkey-badge">{hk}</span>}
                      <span className="cmd-head">
                        <BuildingEmblem type={b.id} size={15} />
                        <span className="cmd-name">{b.id === 'wonder' ? '🏛 Wonder' : b.id === 'castle' ? '🏰 Castle' : b.name}</span>
                      </span>
                      <span className="cmd-cost">
                        {locked ? `Era ${b.era}` : fmtCost(cost)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* HERDABLE SHEEP QUICK-HERD DECK */}
          {!hasSelectedVillager &&
            selectedUnits.length > 0 &&
            selectedUnits.every((u) => UNITS[u.type].isHerdable) && (
              <div className="military-deck">
                <div className="action-grid">
                  <button
                    className="cmd-btn ability-btn"
                    onClick={() => {
                      const tc = snapshot.buildings.find(
                        (b) => b.ownerId === playerId && b.type === 'rajadhani',
                      );
                      if (tc) {
                        onCommand({
                          type: 'move',
                          unitIds: selection.unitIds,
                          x: tc.tileX + tc.size * 0.5 + 1.4,
                          y: tc.tileY + tc.size * 0.5 + 1.4,
                        });
                      }
                    }}
                  >
                    <span className="cmd-name">🐑 Herd to Citadel</span>
                    <span className="cmd-cost">Send beneath Rajadhani TC</span>
                  </button>
                  <button
                    className="cmd-btn"
                    onClick={() => onCommand({ type: 'stop', unitIds: selection.unitIds })}
                  >
                    <span className="cmd-name">⏹ Stop Grazing</span>
                    <span className="cmd-cost">Halt flock here</span>
                  </button>
                </div>
                <div className="muted tiny" style={{ marginTop: 6 }}>
                  Right-click anywhere on map or minimap to move &amp; scout (reveals Fog of War).
                </div>
              </div>
            )}

          {/* MILITARY ORDERS, FORMATIONS, PATROL, GARRISON & ACTIVE TACTICAL ABILITY */}
          {!hasSelectedVillager &&
            selectedUnits.length > 0 &&
            !selectedUnits.every((u) => UNITS[u.type].isHerdable) && (
            <div className="military-deck">
              <div className="deck-tabs">
                <span className="tiny muted" style={{ alignSelf: 'center', marginRight: 4 }}>
                  Formation:
                </span>
                {(
                  [
                    ['line', 'Line', 'W'],
                    ['box', 'Box', 'E'],
                    ['staggered', 'Staggered', 'R'],
                    ['wedge', 'Wedge', 'D'],
                  ] as Array<[FormationType, string, string]>
                ).map(([fId, label, key]) => (
                  <button
                    key={fId}
                    className={`mini-tab ${selection.formation === fId ? 'active' : ''}`}
                    title={`${label} Formation (Hotkey: ${key})`}
                    onClick={() => controllerRef.current?.setFormation(fId)}
                  >
                    {label} <span className="hotkey-inline">[{key}]</span>
                  </button>
                ))}
              </div>
              <div className="action-grid">
                <button
                  className={`cmd-btn ${selection.attackMoveMode ? 'selected' : ''}`}
                  onClick={() => controllerRef.current?.setAttackMoveMode(true)}
                >
                  <span className="hotkey-badge">A</span>
                  <span className="cmd-name">⚔ Attack-Move</span>
                  <span className="cmd-cost">Engage en route</span>
                </button>
                <button
                  className={`cmd-btn ${selection.patrolMode ? 'selected' : ''}`}
                  title="Patrol back and forth between current position and clicked point (Hotkey: Z)"
                  onClick={() => controllerRef.current?.setPatrolMode(true)}
                >
                  <span className="hotkey-badge">Z</span>
                  <span className="cmd-name">🔄 Patrol</span>
                  <span className="cmd-cost">Guard route</span>
                </button>
                <button
                  className="cmd-btn"
                  onClick={() =>
                    onCommand({ type: 'stop', unitIds: selection.unitIds, hold: true })
                  }
                >
                  <span className="hotkey-badge">F</span>
                  <span className="cmd-name">🛡 Hold Ground</span>
                  <span className="cmd-cost">Stand firm</span>
                </button>
                <button
                  className="cmd-btn"
                  onClick={() => onCommand({ type: 'stop', unitIds: selection.unitIds })}
                >
                  <span className="hotkey-badge">S</span>
                  <span className="cmd-name">⏹ Stop</span>
                  <span className="cmd-cost">Cancel orders</span>
                </button>
                <button
                  className={`cmd-btn ${selection.garrisonMode ? 'selected' : ''}`}
                  title="Garrison selected land troops inside a friendly Rajadhani or Burj tower (Hotkey: T)"
                  onClick={() => controllerRef.current?.setGarrisonMode(true)}
                >
                  <span className="hotkey-badge">T</span>
                  <span className="cmd-name">🏰 Garrison</span>
                  <span className="cmd-cost">Enter TC / Burj</span>
                </button>
                {activeAbility && (
                  <button
                    className="cmd-btn ability-btn"
                    disabled={abilityReadyIn > 0}
                    title={activeAbility.description}
                    onClick={() => controllerRef.current?.triggerSelectedAbility()}
                  >
                    <span className="hotkey-badge">Q</span>
                    <span className="cmd-name">★ {activeAbility.name}</span>
                    <span className="cmd-cost">
                      {abilityReadyIn > 0 ? `Cooldown ${abilityReadyIn}s` : 'READY!'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* BUILDING TRAIN / TECH / ERA ADVANCE / BAZAAR DECK */}
          {selectedBuilding && selectedUnits.length === 0 && selectedBuilding.ownerId === playerId && selectedBuilding.built && (() => {
            const b = selectedBuilding;
            const bDef = BUILDINGS[b.type];
            const nextEra = me && me.era < 4 ? ((me.era + 1) as EraNumber) : null;
            let gridSlotIdx = 0;
            const nextGridKey = () => GRID_KEYS[gridSlotIdx++] ?? '';
            return (
              <div className="building-deck">
                <div className="action-grid">
                  {/* Train Units */}
                  {bDef.trains?.map((uid) => {
                    const uDef = UNITS[uid];
                    if (me && !isUnitAvailableForCiv(me.civ, uid)) return null;
                    const locked = (me?.era ?? 1) < uDef.era;
                    const cost = getDiscountedUnitCost(uid);
                    const hk = nextGridKey();
                    return (
                      <button
                        key={uid}
                        className={`cmd-btn ${uDef.civOnly ? 'unique-btn' : ''}`}
                        disabled={locked || !canAfford(cost)}
                        title={`${uDef.name} [${hk}] — ${uDef.description}`}
                        onClick={() =>
                          onCommand({ type: 'train', buildingId: b.id, unitType: uid })
                        }
                      >
                        {hk && <span className="hotkey-badge">{hk}</span>}
                        <span className="cmd-head">
                          <UnitEmblem type={uid} size={15} />
                          <span className="cmd-name">
                            {uDef.civOnly ? '★ ' : ''}
                            {uDef.name}
                          </span>
                        </span>
                        <span className="cmd-cost">
                          {locked ? `Era ${uDef.era}` : fmtCost(cost)}
                        </span>
                      </button>
                    );
                  })}

                  {/* Advance Historical Era */}
                  {bDef.canAdvanceEra && nextEra && (() => {
                    const eDef = ERAS[nextEra];
                    const hk = nextGridKey();
                    return (
                      <button
                        className="cmd-btn era-btn"
                        disabled={!canAfford(eDef.cost)}
                        title={`${eDef.name} [${hk}] (${eDef.period}): ${eDef.unlocksSummary}`}
                        onClick={() => onCommand({ type: 'advance_era', buildingId: b.id })}
                      >
                        {hk && <span className="hotkey-badge">{hk}</span>}
                        <span className="cmd-name">👑 {eDef.name}</span>
                        <span className="cmd-cost">{fmtCost(eDef.cost)}</span>
                      </button>
                    );
                  })()}

                  {/* Technologies */}
                  {bDef.researches?.map((tid) => {
                    if (me && !isTechAvailableForCiv(me.civ, tid)) return null;
                    const tDef = TECHS[tid];
                    const done = me?.techs.includes(tid);
                    if (done) return null;
                    const missingReq = tDef.requires && !me?.techs.includes(tDef.requires);
                    const locked = (me?.era ?? 1) < tDef.era || missingReq;
                    const cost = getDiscountedTechCost(tid);
                    const hk = nextGridKey();
                    return (
                      <button
                        key={tid}
                        className={`cmd-btn tech-btn`}
                        disabled={locked || !canAfford(cost)}
                        title={`${tDef.name} [${hk}]: ${tDef.shortEffect} — ${tDef.description}`}
                        onClick={() =>
                          onCommand({ type: 'research', buildingId: b.id, techId: tid })
                        }
                      >
                        {hk && <span className="hotkey-badge">{hk}</span>}
                        <span className="cmd-name">⚙ {tDef.name}</span>
                        <span className="cmd-cost">
                          {locked ? `Era ${tDef.era}` : fmtCost(cost)}
                        </span>
                      </button>
                    );
                  })}

                  {/* Town Bell (Rajadhani) & Ungarrison All (Rajadhani / Burj Watchtower)! */}
                  {b.type === 'rajadhani' && (
                    <button
                      className={`cmd-btn ${b.townBellActive ? 'bell-active' : 'ability-btn'}`}
                      title={
                        b.townBellActive
                          ? 'Sound All-Clear (B): Ungarrison sheltered villagers and return them to their previous jobs!'
                          : 'Ring Town Bell (B): Call all nearby Kisan villagers to sprint inside your Rajadhani & Burj towers for safety and extra defensive arrows!'
                      }
                      onClick={() => {
                        onCommand({ type: 'ring_town_bell', buildingId: b.id });
                        soundEngine.play('bell');
                      }}
                    >
                      <span className="hotkey-badge">B</span>
                      <span className="cmd-name">
                        {b.townBellActive ? '🔓 Back to Work' : '🔔 Town Bell'}
                      </span>
                      <span className="cmd-cost">
                        {b.townBellActive ? 'Return sheltered Kisans' : 'Shelter nearby villagers'}
                      </span>
                    </button>
                  )}

                  {(bDef.garrisonCapacity ?? 0) > 0 && (
                    <button
                      className="cmd-btn"
                      disabled={b.garrisonedCount === 0}
                      title="Ungarrison all sheltered units (Hotkeys: G or U)"
                      onClick={() => {
                        onCommand({ type: 'ungarrison', buildingId: b.id });
                        soundEngine.play('click');
                      }}
                    >
                      <span className="hotkey-badge">G</span>
                      <span className="cmd-name">🚪 Ungarrison All</span>
                      <span className="cmd-cost">
                        {b.garrisonedCount} / {bDef.garrisonCapacity} inside
                      </span>
                    </button>
                  )}

                  {/* Bazaar Trade Controls */}
                  {bDef.isMarket &&
                    (['food', 'wood', 'stone'] as const).map((res) => {
                      const base = me?.marketPrices[res] ?? 100;
                      const sellGain = Math.round(base * myCiv.bonuses.marketEfficiency);
                      const buyCost = Math.round(base / myCiv.bonuses.marketEfficiency);
                      return (
                        <React.Fragment key={res}>
                          <button
                            className="cmd-btn"
                            disabled={(me?.resources[res] ?? 0) < 100}
                            onClick={() =>
                              onCommand({ type: 'market_trade', action: 'sell', resource: res })
                            }
                          >
                            <span className="cmd-name">Sell 100 {res}</span>
                            <span className="cmd-cost">+{sellGain}G</span>
                          </button>
                          <button
                            className="cmd-btn"
                            disabled={(me?.resources.gold ?? 0) < buyCost}
                            onClick={() =>
                              onCommand({ type: 'market_trade', action: 'buy', resource: res })
                            }
                          >
                            <span className="cmd-name">Buy 100 {res}</span>
                            <span className="cmd-cost">-{buyCost}G</span>
                          </button>
                        </React.Fragment>
                      );
                    })}
                </div>
              </div>
            );
          })()}
        </div>
      </div>

      {/* RAJADHANI / WONDER SAFE-DELETE CONFIRMATION MODAL */}
      {pendingDeleteBuilding && (() => {
        const isRajadhani = pendingDeleteBuilding.type === 'rajadhani';
        const rajadhaniCount = snapshot.buildings.filter(
          (b) => b.ownerId === playerId && b.type === 'rajadhani' && b.hp > 0,
        ).length;
        const bName = isRajadhani ? 'Rajadhani Citadel' : myCiv.wonderName;
        return (
          <div className="modal-backdrop confirm-modal" onClick={() => setPendingDeleteBuilding(null)}>
            <div className="confirm-dialog" onClick={(e) => e.stopPropagation()}>
              <div className="confirm-badge">⚠ CRITICAL BUILDING SELECTED</div>
              <h3>Demolish {bName}?</h3>
              <p className="muted small">
                {isRajadhani
                  ? rajadhaniCount <= 1
                    ? 'Warning: This is your ONLY Rajadhani Citadel! Deleting it will leave your empire unable to train Kisan villagers or advance Historical Eras and can cost you the match.'
                    : `Warning: You have selected your Rajadhani Citadel for deletion (you currently have ${rajadhaniCount} Citadels). Are you sure you want to demolish it?`
                  : `Warning: You have selected your ${myCiv.wonderName} Wonder for deletion! Demolishing it will cancel Wonder Victory.`}
              </p>
              <div className="confirm-actions">
                <button
                  className="btn-primary"
                  autoFocus
                  onClick={() => setPendingDeleteBuilding(null)}
                >
                  Cancel — Keep {isRajadhani ? 'Rajadhani' : 'Wonder'}
                </button>
                <button
                  className="btn-danger"
                  onClick={() => {
                    onCommand({
                      type: 'delete_entity',
                      entityId: pendingDeleteBuilding.id,
                      isBuilding: true,
                    });
                    setPendingDeleteBuilding(null);
                  }}
                >
                  Confirm Demolish
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* POST-GAME TIMELINE STATS OVERLAY */}
      {snapshot.winnerTeam !== null && (
        <PostGameStats
          snapshot={snapshot}
          viewerPlayerId={playerId}
          nextCampaignTitle={nextCampaignTitle}
          onNextCampaign={onNextCampaign}
          onReplayMission={onReplayMission}
          onReturnToMenu={onExitToMenu}
        />
      )}
    </div>
  );
};
