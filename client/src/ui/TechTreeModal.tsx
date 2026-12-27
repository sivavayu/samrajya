import React, { useMemo, useRef, useState } from 'react';
import {
  ABILITIES,
  BUILDINGS,
  CIVILIZATIONS,
  CIVILIZATION_LIST,
  ERAS,
  TECHS,
  UNITS,
  isBuildingAvailableForCiv,
  isTechAvailableForCiv,
  isUnitAvailableForCiv,
  type BuildingTypeId,
  type CivId,
  type EraNumber,
  type PlayerState,
  type ResourceStock,
  type TechId,
  type UnitTypeId,
} from '@samrajya/shared';
import { BuildingEmblem, CivCrest, UnitEmblem } from './HudIcons';

interface TechTreeModalProps {
  initialCiv?: CivId;
  activePlayer?: PlayerState;
  builtTypes?: Set<string>;
  onClose: () => void;
}

type TreeNodeKind = 'building' | 'unit' | 'tech';

interface TreeNodeSpec {
  key: string;
  kind: TreeNodeKind;
  refId: BuildingTypeId | UnitTypeId | TechId;
  era: EraNumber;
  /** Sub-row within its Era band: 0 = top row of band, 1 = bottom row of band */
  subRow: 0 | 1;
  /** Column index in the unified tree canvas */
  col: number;
  /** Optional parent node key for drawing orthogonal tree edges */
  parentKey?: string;
}

interface BranchGroup {
  id: string;
  label: string;
  startCol: number;
  endCol: number;
  accent: string;
}

const BRANCH_GROUPS: BranchGroup[] = [
  { id: 'padati', label: 'Padati · Infantry', startCol: 0, endCol: 2, accent: '#d97736' },
  { id: 'dhanurdhar', label: 'Dhanurdhar · Ranged', startCol: 3, endCol: 5, accent: '#3d9970' },
  { id: 'ashvarohi', label: 'Ashvarohi · Cavalry', startCol: 6, endCol: 8, accent: '#4f86d9' },
  { id: 'gajabala', label: 'Gajabala · Elephants', startCol: 9, endCol: 10, accent: '#d49a2a' },
  { id: 'topkhana', label: 'Topkhana · Siege', startCol: 11, endCol: 13, accent: '#c94c4c' },
  { id: 'lohakara', label: 'Lohakara · Forge', startCol: 14, endCol: 16, accent: '#a86ee8' },
  { id: 'forts', label: 'Durga · Fortifications', startCol: 17, endCol: 18, accent: '#c9975b' },
  { id: 'mandir', label: 'Mandir · Monastery', startCol: 19, endCol: 20, accent: '#e0a943' },
  { id: 'bandar', label: 'Bandar · Navy', startCol: 21, endCol: 22, accent: '#2e9ec4' },
  { id: 'civic', label: 'Imperial Civic & Economy', startCol: 23, endCol: 26, accent: '#b58d3d' },
];

const UNIFIED_TREE_NODES: TreeNodeSpec[] = [
  // === BRANCH 1: PADATI INFANTRY (Cols 0-2) ===
  { key: 'b:sainik_shala', kind: 'building', refId: 'sainik_shala', era: 1, subRow: 0, col: 1 },
  { key: 'u:paik', kind: 'unit', refId: 'paik', era: 1, subRow: 1, col: 0, parentKey: 'b:sainik_shala' },
  { key: 'u:bhala', kind: 'unit', refId: 'bhala', era: 1, subRow: 1, col: 2, parentKey: 'b:sainik_shala' },
  { key: 'u:khandayat', kind: 'unit', refId: 'khandayat', era: 2, subRow: 0, col: 0, parentKey: 'u:paik' },
  { key: 'u:velaikkarar', kind: 'unit', refId: 'velaikkarar', era: 3, subRow: 0, col: 0, parentKey: 'u:khandayat' },
  { key: 'u:mavala', kind: 'unit', refId: 'mavala', era: 3, subRow: 0, col: 1, parentKey: 'b:sainik_shala' },
  { key: 'u:lenka', kind: 'unit', refId: 'lenka', era: 3, subRow: 0, col: 2, parentKey: 'u:bhala' },

  // === BRANCH 2: DHANURDHAR RANGED & GUNPOWDER (Cols 3-5) ===
  { key: 'b:dhanush_shala', kind: 'building', refId: 'dhanush_shala', era: 1, subRow: 0, col: 4 },
  { key: 'u:longbowman', kind: 'unit', refId: 'longbowman', era: 1, subRow: 1, col: 4, parentKey: 'b:dhanush_shala' },
  { key: 'u:skirmisher', kind: 'unit', refId: 'skirmisher', era: 2, subRow: 0, col: 3, parentKey: 'u:longbowman' },
  { key: 'u:chakram', kind: 'unit', refId: 'chakram', era: 2, subRow: 0, col: 5, parentKey: 'u:longbowman' },
  { key: 'u:bandukchi', kind: 'unit', refId: 'bandukchi', era: 4, subRow: 0, col: 4, parentKey: 'u:longbowman' },

  // === BRANCH 3: ASHVAROHI CAVALRY (Cols 6-8) ===
  { key: 'b:ashvashala', kind: 'building', refId: 'ashvashala', era: 1, subRow: 0, col: 7 },
  { key: 'u:sawar', kind: 'unit', refId: 'sawar', era: 1, subRow: 1, col: 7, parentKey: 'b:ashvashala' },
  { key: 'u:lancer', kind: 'unit', refId: 'lancer', era: 3, subRow: 0, col: 6, parentKey: 'u:sawar' },
  { key: 'u:horse_archer', kind: 'unit', refId: 'horse_archer', era: 3, subRow: 0, col: 8, parentKey: 'u:sawar' },
  { key: 'u:marwari_lancer', kind: 'unit', refId: 'marwari_lancer', era: 3, subRow: 1, col: 6, parentKey: 'u:lancer' },
  { key: 'u:iqta_horseman', kind: 'unit', refId: 'iqta_horseman', era: 3, subRow: 1, col: 8, parentKey: 'u:horse_archer' },

  // === BRANCH 4: GAJABALA ELEPHANTS (Cols 9-10) ===
  { key: 'b:pilkhana', kind: 'building', refId: 'pilkhana', era: 3, subRow: 0, col: 9 },
  { key: 'u:war_elephant', kind: 'unit', refId: 'war_elephant', era: 3, subRow: 1, col: 9, parentKey: 'b:pilkhana' },
  { key: 'u:nayaka_elephant', kind: 'unit', refId: 'nayaka_elephant', era: 3, subRow: 1, col: 10, parentKey: 'b:pilkhana' },

  // === BRANCH 5: TOPKHANA SIEGE & ARTILLERY (Cols 11-13) ===
  { key: 'b:topkhana', kind: 'building', refId: 'topkhana', era: 2, subRow: 0, col: 12 },
  { key: 'u:ram', kind: 'unit', refId: 'ram', era: 2, subRow: 1, col: 11, parentKey: 'b:topkhana' },
  { key: 'u:manjaniq', kind: 'unit', refId: 'manjaniq', era: 3, subRow: 0, col: 11, parentKey: 'u:ram' },
  { key: 'u:baan_cart', kind: 'unit', refId: 'baan_cart', era: 3, subRow: 0, col: 12, parentKey: 'b:topkhana' },
  { key: 'u:zamburak', kind: 'unit', refId: 'zamburak', era: 3, subRow: 0, col: 13, parentKey: 'b:topkhana' },
  { key: 'u:cannon', kind: 'unit', refId: 'cannon', era: 4, subRow: 0, col: 11, parentKey: 'u:manjaniq' },
  { key: 't:saltpeter_corning', kind: 'tech', refId: 'saltpeter_corning', era: 4, subRow: 0, col: 12, parentKey: 'u:baan_cart' },
  { key: 't:araba_doctrine', kind: 'tech', refId: 'araba_doctrine', era: 4, subRow: 0, col: 13, parentKey: 'u:zamburak' },

  // === BRANCH 6: LOHAKARA BLACKSMITH (Cols 14-16) ===
  { key: 'b:lohakara', kind: 'building', refId: 'lohakara', era: 2, subRow: 0, col: 15 },
  { key: 't:wootz_steel_1', kind: 'tech', refId: 'wootz_steel_1', era: 2, subRow: 1, col: 14, parentKey: 'b:lohakara' },
  { key: 't:lamellar_armor_1', kind: 'tech', refId: 'lamellar_armor_1', era: 2, subRow: 1, col: 15, parentKey: 'b:lohakara' },
  { key: 't:composite_bowcraft', kind: 'tech', refId: 'composite_bowcraft', era: 2, subRow: 1, col: 16, parentKey: 'b:lohakara' },
  { key: 't:wootz_steel_2', kind: 'tech', refId: 'wootz_steel_2', era: 3, subRow: 0, col: 14, parentKey: 't:wootz_steel_1' },
  { key: 't:lamellar_armor_2', kind: 'tech', refId: 'lamellar_armor_2', era: 3, subRow: 0, col: 15, parentKey: 't:lamellar_armor_1' },
  { key: 't:stirrup_barding', kind: 'tech', refId: 'stirrup_barding', era: 3, subRow: 0, col: 16, parentKey: 't:composite_bowcraft' },

  // === BRANCH 7: DURGA FORTIFICATIONS & CASTLE (Cols 17-18) ===
  { key: 'b:wall', kind: 'building', refId: 'wall', era: 2, subRow: 0, col: 17 },
  { key: 'b:burj', kind: 'building', refId: 'burj', era: 2, subRow: 0, col: 18 },
  { key: 'b:gate', kind: 'building', refId: 'gate', era: 2, subRow: 1, col: 17, parentKey: 'b:wall' },
  { key: 'b:castle', kind: 'building', refId: 'castle', era: 3, subRow: 0, col: 18, parentKey: 'b:burj' },

  // === BRANCH 8: MANDIR MONASTERY (Cols 19-20) ===
  { key: 'b:mandir', kind: 'building', refId: 'mandir', era: 2, subRow: 0, col: 19 },
  { key: 'u:healer', kind: 'unit', refId: 'healer', era: 2, subRow: 1, col: 19, parentKey: 'b:mandir' },
  { key: 't:shilpa_masonry', kind: 'tech', refId: 'shilpa_masonry', era: 2, subRow: 1, col: 20, parentKey: 'b:mandir' },
  { key: 't:shoora_medicine', kind: 'tech', refId: 'shoora_medicine', era: 3, subRow: 0, col: 19, parentKey: 'u:healer' },
  { key: 't:dharma_devotion', kind: 'tech', refId: 'dharma_devotion', era: 3, subRow: 0, col: 20, parentKey: 't:shilpa_masonry' },

  // === BRANCH 9: BANDAR NAVY (Cols 21-22) ===
  { key: 'b:bandar', kind: 'building', refId: 'bandar', era: 1, subRow: 0, col: 21 },
  { key: 'u:fishing_boat', kind: 'unit', refId: 'fishing_boat', era: 1, subRow: 1, col: 21, parentKey: 'b:bandar' },
  { key: 'u:war_galley', kind: 'unit', refId: 'war_galley', era: 2, subRow: 0, col: 21, parentKey: 'u:fishing_boat' },
  { key: 'u:trade_dhow', kind: 'unit', refId: 'trade_dhow', era: 2, subRow: 0, col: 22, parentKey: 'b:bandar' },
  { key: 'u:fire_ship', kind: 'unit', refId: 'fire_ship', era: 3, subRow: 0, col: 21, parentKey: 'u:war_galley' },
  { key: 'u:cannon_frigate', kind: 'unit', refId: 'cannon_frigate', era: 4, subRow: 0, col: 21, parentKey: 'u:fire_ship' },

  // === BRANCH 10: IMPERIAL CIVIC & ECONOMY (Cols 23-26) ===
  { key: 'b:dhanagar', kind: 'building', refId: 'dhanagar', era: 1, subRow: 0, col: 23 },
  { key: 'b:baoli', kind: 'building', refId: 'baoli', era: 1, subRow: 0, col: 24 },
  { key: 'b:rajadhani', kind: 'building', refId: 'rajadhani', era: 1, subRow: 0, col: 25 },
  { key: 'b:farm', kind: 'building', refId: 'farm', era: 1, subRow: 1, col: 23, parentKey: 'b:dhanagar' },
  { key: 'b:karkhana', kind: 'building', refId: 'karkhana', era: 1, subRow: 1, col: 24, parentKey: 'b:baoli' },
  { key: 'u:villager', kind: 'unit', refId: 'villager', era: 1, subRow: 1, col: 25, parentKey: 'b:rajadhani' },
  { key: 'b:grama', kind: 'building', refId: 'grama', era: 1, subRow: 1, col: 26, parentKey: 'b:rajadhani' },
  { key: 't:eri_hydraulics', kind: 'tech', refId: 'eri_hydraulics', era: 2, subRow: 0, col: 23, parentKey: 'b:farm' },
  { key: 'b:bazaar', kind: 'building', refId: 'bazaar', era: 2, subRow: 0, col: 25, parentKey: 'u:villager' },
  { key: 'u:trade_cart', kind: 'unit', refId: 'trade_cart', era: 2, subRow: 1, col: 25, parentKey: 'b:bazaar' },
  { key: 't:ayyavole_guilds', kind: 'tech', refId: 'ayyavole_guilds', era: 3, subRow: 0, col: 25, parentKey: 'u:trade_cart' },
  { key: 'b:wonder', kind: 'building', refId: 'wonder', era: 4, subRow: 0, col: 26, parentKey: 'b:grama' },
];

// Layout geometry constants (px)
const TOTAL_COLS = 27;
const NODE_W = 128;
const NODE_H = 64;
const COL_PITCH = 142;
const PAD_LEFT = 16;
const HEADER_H = 34;
const ERA_BAND_H = 166;
const SUBROW_OFFSETS: [number, number] = [14, 92];

const colToX = (col: number): number => PAD_LEFT + col * COL_PITCH;
const nodeToY = (era: EraNumber, subRow: 0 | 1): number =>
  HEADER_H + (era - 1) * ERA_BAND_H + SUBROW_OFFSETS[subRow];

const fmtCost = (c: ResourceStock): string => {
  const parts: string[] = [];
  if (c.food > 0) parts.push(`${c.food}F`);
  if (c.wood > 0) parts.push(`${c.wood}W`);
  if (c.gold > 0) parts.push(`${c.gold}G`);
  if (c.stone > 0) parts.push(`${c.stone}S`);
  return parts.join(' ') || 'Free';
};

export const TechTreeModal: React.FC<TechTreeModalProps> = ({
  initialCiv = 'chola',
  activePlayer,
  builtTypes,
  onClose,
}) => {
  const [selectedCiv, setSelectedCiv] = useState<CivId>(initialCiv);
  const [inspectedKey, setInspectedKey] = useState<string>('b:sainik_shala');
  const [showBonuses, setShowBonuses] = useState<boolean>(true);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startLeft: number;
    startTop: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    startLeft: 0,
    startTop: 0,
  });

  const civ = CIVILIZATIONS[selectedCiv];
  const isViewingOwnCiv = activePlayer?.civ === selectedCiv;
  const currentEra = isViewingOwnCiv ? activePlayer.era : 4;
  const eras: EraNumber[] = [1, 2, 3, 4];

  const canvasW = PAD_LEFT * 2 + TOTAL_COLS * COL_PITCH;
  const canvasH = HEADER_H + 4 * ERA_BAND_H;

  const nodeMap = useMemo(() => {
    const m = new Map<string, TreeNodeSpec>();
    for (const n of UNIFIED_TREE_NODES) m.set(n.key, n);
    return m;
  }, []);

  const nodeAvailability = useMemo(() => {
    const avail = new Map<string, { enabled: boolean; reason?: string; isUnique: boolean }>();
    for (const n of UNIFIED_TREE_NODES) {
      if (n.kind === 'building') {
        const bId = n.refId as BuildingTypeId;
        const ok = isBuildingAvailableForCiv(selectedCiv, bId);
        avail.set(n.key, {
          enabled: ok,
          isUnique: bId === 'castle' || bId === 'wonder',
          reason: ok ? undefined : `Unavailable to the ${civ.name}`,
        });
      } else if (n.kind === 'unit') {
        const uId = n.refId as UnitTypeId;
        const uDef = UNITS[uId];
        const ok = isUnitAvailableForCiv(selectedCiv, uId);
        let reason: string | undefined;
        if (!ok) {
          if (uDef.civOnly && uDef.civOnly !== selectedCiv) {
            reason = `Unique to ${CIVILIZATIONS[uDef.civOnly].name}`;
          } else {
            reason = `Unavailable to the ${civ.name}`;
          }
        }
        avail.set(n.key, {
          enabled: ok,
          isUnique: uDef.civOnly === selectedCiv,
          reason,
        });
      } else {
        const tId = n.refId as TechId;
        const ok = isTechAvailableForCiv(selectedCiv, tId);
        avail.set(n.key, {
          enabled: ok,
          isUnique: tId === 'araba_doctrine' && selectedCiv === 'mughal',
          reason: ok ? undefined : `Unavailable to the ${civ.name}`,
        });
      }
    }
    return avail;
  }, [selectedCiv, civ.name]);

  const counts = useMemo(() => {
    let enabled = 0;
    let disabled = 0;
    for (const info of nodeAvailability.values()) {
      if (info.enabled) enabled++;
      else disabled++;
    }
    return { enabled, disabled, total: enabled + disabled };
  }, [nodeAvailability]);

  const scrollToBranch = (branch: BranchGroup) => {
    if (!scrollRef.current) return;
    const targetX = Math.max(0, colToX(branch.startCol) - 24);
    scrollRef.current.scrollTo({ left: targetX, behavior: 'smooth' });
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!scrollRef.current || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startLeft: scrollRef.current.scrollLeft,
      startTop: scrollRef.current.scrollTop,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragRef.current.active || !scrollRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    scrollRef.current.scrollLeft = dragRef.current.startLeft - dx;
    scrollRef.current.scrollTop = dragRef.current.startTop - dy;
  };

  const stopDrag = () => {
    dragRef.current.active = false;
  };

  const getDisplayName = (n: TreeNodeSpec): string => {
    if (n.kind === 'building') {
      const bId = n.refId as BuildingTypeId;
      if (bId === 'castle') return civ.castleName;
      if (bId === 'mandir') return civ.templeName;
      if (bId === 'wonder') return civ.wonderName;
      return BUILDINGS[bId].name;
    }
    if (n.kind === 'unit') return UNITS[n.refId as UnitTypeId].name;
    return TECHS[n.refId as TechId].name;
  };

  const getNodeMeta = (n: TreeNodeSpec) => {
    const status = nodeAvailability.get(n.key)!;
    const name = getDisplayName(n);
    if (n.kind === 'building') {
      const b = BUILDINGS[n.refId as BuildingTypeId];
      const done = Boolean(isViewingOwnCiv && builtTypes?.has(b.id));
      return {
        name,
        subtitle: b.id === 'wonder' ? civ.wonderSubtitle : b.subtitle,
        cost: fmtCost(b.cost),
        stats: `HP ${b.hp} · Armor ${b.meleeArmor}/${b.pierceArmor}${b.garrisonCapacity ? ` · Garrison ${b.garrisonCapacity}` : ''}${b.popProvided ? ` · +${b.popProvided} Pop` : ''}`,
        description: b.description,
        done,
        status,
      };
    }
    if (n.kind === 'unit') {
      const u = UNITS[n.refId as UnitTypeId];
      return {
        name,
        subtitle: u.title,
        cost: fmtCost(u.cost),
        stats: `HP ${u.hp} · ATK ${u.attack} · ARM ${u.meleeArmor}/${u.pierceArmor}${u.range > 1.5 ? ` · RNG ${u.range}` : ''}${u.ability ? ` · ★ ${ABILITIES[u.ability].name}` : ''}`,
        description: u.description,
        done: false,
        status,
      };
    }
    const t = TECHS[n.refId as TechId];
    const done = Boolean(isViewingOwnCiv && activePlayer?.techs.includes(t.id));
    return {
      name,
      subtitle: t.shortEffect,
      cost: fmtCost(t.cost),
      stats: `Era ${['I', 'II', 'III', 'IV'][t.era - 1]} · Researched at ${BUILDINGS[t.building].name}${t.requires ? ` · Requires ${TECHS[t.requires].name}` : ''}`,
      description: t.description,
      done,
      status,
    };
  };

  const inspectedNode = nodeMap.get(inspectedKey) ?? UNIFIED_TREE_NODES[0];
  const inspectedMeta = getNodeMeta(inspectedNode);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel techtree-panel techtree-unified-panel" onClick={(e) => e.stopPropagation()}>
        {/* Header Bar with Dropdown Selector + Close */}
        <div className="modal-header techtree-header-bar">
          <div className="techtree-title-block">
            <h2>Unified Imperial Technology Tree</h2>
            <p className="muted small">
              Single tree across all 7 Medieval Indian empires. Switch civilizations to inspect enabled branches &amp; red-crossed (✕) unavailable units/techs. (Hotkey: F5)
            </p>
          </div>
          <div className="techtree-header-controls">
            <label className="techtree-select-wrap">
              <span className="tiny muted">Civilization:</span>
              <select
                aria-label="Select Civilization"
                className="techtree-civ-select"
                value={selectedCiv}
                onChange={(e) => setSelectedCiv(e.target.value as CivId)}
                style={{ borderColor: civ.palette.banner }}
              >
                {CIVILIZATION_LIST.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.region}){activePlayer?.civ === c.id ? ' [YOU]' : ''}
                  </option>
                ))}
              </select>
            </label>
            <button
              className="btn-ghost btn-sm"
              onClick={() => setShowBonuses((v) => !v)}
              title="Toggle Civilization Bonuses Banner"
            >
              {showBonuses ? 'Hide Traits' : 'Show Traits'}
            </button>
            <button className="btn-ghost" onClick={onClose}>
              ✕ Close
            </button>
          </div>
        </div>

        {/* 7 Quick Civilization Buttons + Status Legend */}
        <div className="techtree-toolbar-row">
          <div className="techtree-civ-tabs">
            {CIVILIZATION_LIST.map((c) => (
              <button
                key={c.id}
                className={`techtree-civ-btn ${selectedCiv === c.id ? 'active' : ''}`}
                style={selectedCiv === c.id ? { borderColor: c.palette.banner } : undefined}
                onClick={() => setSelectedCiv(c.id)}
              >
                <CivCrest civ={c.id} color={c.palette.banner} size={16} />
                <span>{c.name.replace(' Empire', '').replace(' Kingdoms', '').replace(' Confederacy', '')}</span>
                {activePlayer?.civ === c.id && <span className="pill-tiny">YOU</span>}
              </button>
            ))}
          </div>
          <div className="techtree-legend">
            <span className="tt-leg-item building">■ Building</span>
            <span className="tt-leg-item unit">■ Unit</span>
            <span className="tt-leg-item tech">■ Tech</span>
            <span className="tt-leg-item unique">★ Unique</span>
            <span className="tt-leg-item disabled">✕ Disabled ({counts.disabled})</span>
            <span className="tt-leg-item enabled">✓ Available ({counts.enabled}/{counts.total})</span>
          </div>
        </div>

        {/* Collapsible Civilization Overview & Traits Banner */}
        {showBonuses && (
          <div className="techtree-civ-banner compact" style={{ borderLeftColor: civ.palette.banner }}>
            <div className="techtree-civ-head">
              <div>
                <h3>
                  {civ.name} <span className="muted small">({civ.region} · {civ.eraSpan})</span>
                </h3>
                <span className="gold-text tiny">{civ.motto}</span>
              </div>
              <div className="techtree-monuments-inline">
                <span className="techtree-bonus-chip">★ {UNITS[civ.uniqueUnit].name}</span>
                <span className="techtree-bonus-chip">🏰 {civ.castleName}</span>
                <span className="techtree-bonus-chip">🛕 {civ.templeName}</span>
                <span className="techtree-bonus-chip">🏛 {civ.wonderName}</span>
              </div>
            </div>
            <div className="techtree-bonuses">
              {civ.highlights.map((h, i) => (
                <span key={i} className="techtree-bonus-chip">
                  ✦ {h}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Branch Quick-Jump Bar */}
        <div className="techtree-branch-nav">
          <span className="tiny muted">Jump to branch (or drag tree):</span>
          {BRANCH_GROUPS.map((bg) => (
            <button
              key={bg.id}
              className="techtree-branch-chip"
              style={{ borderBottomColor: bg.accent }}
              onClick={() => scrollToBranch(bg)}
            >
              {bg.label.split(' · ')[1] ?? bg.label}
            </button>
          ))}
        </div>

        {/* Main Unified 2D Scrollable Tree Viewport: Sticky Left Era Rail + Sticky Top Branch Headers + Full Era I-IV Canvas */}
        <div
          ref={scrollRef}
          className="techtree-viewport"
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={stopDrag}
          onMouseLeave={stopDrag}
        >
          <div className="techtree-scroll-inner" style={{ width: 132 + canvasW, height: canvasH }}>
            {/* Sticky Left Vertical Era Swimlanes */}
            <div className="techtree-era-rail" style={{ height: canvasH }}>
              <div className="techtree-era-rail-header" style={{ height: HEADER_H }}>
                ERAS
              </div>
              {eras.map((eraNum) => {
                const eraDef = ERAS[eraNum];
                const eraUnlocked = !isViewingOwnCiv || currentEra >= eraNum;
                return (
                  <div
                    key={eraNum}
                    className={`techtree-era-band-label ${eraUnlocked ? 'unlocked' : 'locked'}`}
                    style={{ height: ERA_BAND_H }}
                  >
                    <span className="era-numeral">{['I', 'II', 'III', 'IV'][eraNum - 1]}</span>
                    <strong>{eraDef.name}</strong>
                    <span className="tiny muted">{eraDef.period}</span>
                    <span className="tiny gold-text">
                      {eraNum === 1 ? 'Starting Era' : fmtCost(eraDef.cost)}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Full-Height Unified Tree Canvas (Era I through Era IV with ZERO clipping!) */}
            <div
              className="techtree-canvas"
              style={{ width: canvasW, height: canvasH }}
            >
              {/* Era Horizontal Swimlane Bands */}
              {eras.map((eraNum) => {
                const top = HEADER_H + (eraNum - 1) * ERA_BAND_H;
                const eraUnlocked = !isViewingOwnCiv || currentEra >= eraNum;
                return (
                  <div
                    key={eraNum}
                    className={`techtree-swimlane era-${eraNum} ${eraUnlocked ? '' : 'locked'}`}
                    style={{ top, height: ERA_BAND_H }}
                  />
                );
              })}

              {/* Branch Vertical Column Dividers */}
              {BRANCH_GROUPS.map((bg) => {
                const left = colToX(bg.startCol) - 7;
                const width = (bg.endCol - bg.startCol + 1) * COL_PITCH - 2;
                return (
                  <div
                    key={`col-${bg.id}`}
                    className="techtree-branch-panel"
                    style={{ left, width, height: canvasH }}
                  />
                );
              })}

              {/* Sticky Top Branch Header Strip (always visible even when scrolled down to Era IV!) */}
              <div className="techtree-branch-header-strip" style={{ width: canvasW, height: HEADER_H }}>
                {BRANCH_GROUPS.map((bg) => {
                  const left = colToX(bg.startCol) - 7;
                  const width = (bg.endCol - bg.startCol + 1) * COL_PITCH - 2;
                  return (
                    <div
                      key={`hdr-${bg.id}`}
                      className="techtree-branch-header"
                      style={{ left, width, height: HEADER_H, borderBottomColor: bg.accent }}
                    >
                      <span className="branch-dot" style={{ background: bg.accent }} />
                      <span>{bg.label}</span>
                    </div>
                  );
                })}
              </div>

              {/* Orthogonal SVG Tree Connectors (Parent -> Child) */}
              <svg
                className="techtree-edges-svg"
                width={canvasW}
                height={canvasH}
                viewBox={`0 0 ${canvasW} ${canvasH}`}
              >
                <defs>
                  <marker
                    id="tt-arrow-on"
                    viewBox="0 0 8 8"
                    refX="6"
                    refY="4"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto"
                  >
                    <path d="M 0 1 L 7 4 L 0 7 z" fill="#e5b84b" />
                  </marker>
                  <marker
                    id="tt-arrow-off"
                    viewBox="0 0 8 8"
                    refX="6"
                    refY="4"
                    markerWidth="5.5"
                    markerHeight="5.5"
                    orient="auto"
                  >
                    <path d="M 0 1 L 7 4 L 0 7 z" fill="#7c4747" />
                  </marker>
                </defs>
                {UNIFIED_TREE_NODES.map((child) => {
                  if (!child.parentKey) return null;
                  const parent = nodeMap.get(child.parentKey);
                  if (!parent) return null;

                  const x1 = colToX(parent.col) + NODE_W / 2;
                  const y1 = nodeToY(parent.era, parent.subRow) + NODE_H;
                  const x2 = colToX(child.col) + NODE_W / 2;
                  const y2 = nodeToY(child.era, child.subRow) - 2;

                  const parentEnabled = nodeAvailability.get(parent.key)?.enabled ?? true;
                  const childEnabled = nodeAvailability.get(child.key)?.enabled ?? true;
                  const edgeEnabled = parentEnabled && childEnabled;

                  // Orthogonal trunk routing branching cleanly below the parent
                  let d: string;
                  if (Math.abs(x1 - x2) < 2) {
                    d = `M ${x1} ${y1} L ${x2} ${y2}`;
                  } else {
                    const elbowY = y1 + Math.min(9, Math.max(4, (y2 - y1) * 0.5));
                    d = `M ${x1} ${y1} L ${x1} ${elbowY} L ${x2} ${elbowY} L ${x2} ${y2}`;
                  }

                  return (
                    <path
                      key={`${parent.key}->${child.key}`}
                      d={d}
                      fill="none"
                      stroke={edgeEnabled ? '#d8a63c' : '#7b3e3e'}
                      strokeWidth={edgeEnabled ? 2.1 : 1.5}
                      strokeDasharray={edgeEnabled ? undefined : '4 4'}
                      strokeOpacity={edgeEnabled ? 0.92 : 0.65}
                      markerEnd={edgeEnabled ? 'url(#tt-arrow-on)' : 'url(#tt-arrow-off)'}
                    />
                  );
                })}
              </svg>

              {/* Tree Nodes */}
              {UNIFIED_TREE_NODES.map((n) => {
                const x = colToX(n.col);
                const y = nodeToY(n.era, n.subRow);
                const meta = getNodeMeta(n);
                const isSelected = inspectedKey === n.key;
                const enabled = meta.status.enabled;

                return (
                  <button
                    key={n.key}
                    type="button"
                    className={[
                      'tt-node',
                      `tt-kind-${n.kind}`,
                      enabled ? 'tt-enabled' : 'tt-disabled',
                      meta.status.isUnique && enabled ? 'tt-unique' : '',
                      meta.done ? 'tt-done' : '',
                      isSelected ? 'tt-selected' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    style={{ left: x, top: y, width: NODE_W, height: NODE_H }}
                    onMouseEnter={() => setInspectedKey(n.key)}
                    onClick={() => setInspectedKey(n.key)}
                    title={
                      enabled
                        ? `${meta.name} (${meta.cost}) — ${meta.description}`
                        : `DISABLED: ${meta.name} — ${meta.status.reason}`
                    }
                  >
                    <div className="tt-node-header">
                      <span className="tt-node-icon">
                        {n.kind === 'building' ? (
                          <BuildingEmblem type={n.refId as BuildingTypeId} size={15} />
                        ) : n.kind === 'unit' ? (
                          <UnitEmblem type={n.refId as UnitTypeId} size={15} />
                        ) : (
                          <span className="tt-tech-glyph">⚙</span>
                        )}
                      </span>
                      <span className="tt-node-title">
                        {meta.status.isUnique && enabled ? '★ ' : ''}
                        {meta.name}
                      </span>
                    </div>
                    <div className="tt-node-footer">
                      <span className="tt-node-cost">{meta.cost}</span>
                      {meta.done && <span className="tt-done-badge">✓</span>}
                      {!enabled && <span className="tt-disabled-tag">✕</span>}
                    </div>

                    {/* Crimson X Overlay on Disabled Nodes */}
                    {!enabled && (
                      <svg
                        className="tt-red-cross"
                        viewBox="0 0 128 64"
                        preserveAspectRatio="none"
                        aria-hidden="true"
                      >
                        <line x1="12" y1="8" x2="116" y2="56" stroke="#ff3b3b" strokeWidth="4.2" strokeLinecap="round" />
                        <line x1="116" y1="8" x2="12" y2="56" stroke="#ff3b3b" strokeWidth="4.2" strokeLinecap="round" />
                      </svg>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom Node Detail Inspector Dock */}
        <div className={`techtree-inspector ${inspectedMeta.status.enabled ? 'is-enabled' : 'is-disabled'}`}>
          <div className="tt-insp-left">
            <span className={`tt-insp-badge ${inspectedMeta.status.enabled ? 'ok' : 'no'}`}>
              {inspectedMeta.status.enabled ? `✓ ENABLED FOR ${civ.name.toUpperCase()}` : `✕ ${inspectedMeta.status.reason?.toUpperCase() ?? 'DISABLED'}`}
            </span>
            <div className="tt-insp-title-row">
              <strong>{inspectedMeta.name}</strong>
              <span className="tt-insp-cost">{inspectedMeta.cost}</span>
              <span className="tiny muted">· Era {['I', 'II', 'III', 'IV'][inspectedNode.era - 1]} · {inspectedMeta.subtitle}</span>
            </div>
            <div className="tt-insp-stats">{inspectedMeta.stats}</div>
          </div>
          <div className="tt-insp-desc">{inspectedMeta.description}</div>
        </div>
      </div>
    </div>
  );
};
