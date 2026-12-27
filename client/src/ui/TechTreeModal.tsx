import React, { useState } from 'react';
import {
  ABILITIES,
  BUILDING_LIST,
  CIVILIZATIONS,
  CIVILIZATION_LIST,
  ERAS,
  TECH_LIST,
  UNIT_LIST,
  type CivId,
  type EraNumber,
  type PlayerState,
  type ResourceStock,
} from '@samrajya/shared';
import { BuildingEmblem, CivCrest, UnitEmblem } from './HudIcons';

interface TechTreeModalProps {
  initialCiv?: CivId;
  activePlayer?: PlayerState;
  builtTypes?: Set<string>;
  onClose: () => void;
}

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
  const civ = CIVILIZATIONS[selectedCiv];
  const isViewingOwnCiv = activePlayer?.civ === selectedCiv;
  const currentEra = isViewingOwnCiv ? activePlayer.era : 4;

  const eras: EraNumber[] = [1, 2, 3, 4];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel techtree-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>Civilization Technology Tree</h2>
            <p className="muted small">
              Inspect every Era I–IV building, Chaturanga &amp; gunpowder unit, ★ Unique Unit, Castle, Regional Temple, Wonder, and technology for all 7 Medieval Indian empires. (Hotkey: F5)
            </p>
          </div>
          <button className="btn-ghost" onClick={onClose}>
            ✕ Close
          </button>
        </div>

        {/* 6 Civilization Selector Tabs */}
        <div className="techtree-civ-tabs">
          {CIVILIZATION_LIST.map((c) => (
            <button
              key={c.id}
              className={`techtree-civ-btn ${selectedCiv === c.id ? 'active' : ''}`}
              style={selectedCiv === c.id ? { borderColor: c.palette.banner } : undefined}
              onClick={() => setSelectedCiv(c.id)}
            >
              <CivCrest civ={c.id} color={c.palette.banner} size={18} />
              <span>{c.name}</span>
              {activePlayer?.civ === c.id && <span className="pill-tiny">YOU</span>}
            </button>
          ))}
        </div>

        {/* Selected Civilization Overview Banner */}
        <div className="techtree-civ-banner" style={{ borderLeftColor: civ.palette.banner }}>
          <div className="techtree-civ-head">
            <div>
              <h3>
                {civ.name} <span className="muted small">({civ.region})</span>
              </h3>
              <div className="gold-text small">{civ.motto}</div>
            </div>
            <span className="pill">Unique Unit: ★ {UNIT_LIST.find((u) => u.id === civ.uniqueUnit)?.name}</span>
          </div>
          <div className="techtree-bonuses" style={{ marginBottom: 4 }}>
            <span className="techtree-bonus-chip">🏰 Castle: {civ.castleName}</span>
            <span className="techtree-bonus-chip">🛕 Temple: {civ.templeName}</span>
            <span className="techtree-bonus-chip">🏛 Wonder: {civ.wonderName}</span>
          </div>
          <div className="techtree-bonuses">
            {civ.highlights.map((h, i) => (
              <span key={i} className="techtree-bonus-chip">
                ✦ {h}
              </span>
            ))}
          </div>
        </div>

        {/* 4-Column Era I -> IV Tech Tree Grid */}
        <div className="techtree-body">
          <div className="techtree-columns">
            {eras.map((eraNum) => {
              const eraDef = ERAS[eraNum];
              const eraUnlocked = !isViewingOwnCiv || currentEra >= eraNum;
              const buildingsInEra = BUILDING_LIST.filter((b) => b.era === eraNum);
              const unitsInEra = UNIT_LIST.filter(
                (u) =>
                  u.era === eraNum &&
                  !u.isHerdable &&
                  !u.isHuntable &&
                  (!u.civOnly || u.civOnly === selectedCiv),
              );
              const techsInEra = TECH_LIST.filter((t) => t.era === eraNum);

              return (
                <section
                  key={eraNum}
                  className={`techtree-era-col ${eraUnlocked ? 'unlocked' : 'locked'}`}
                >
                  <header className="techtree-era-head">
                    <span className="era-numeral">{['I', 'II', 'III', 'IV'][eraNum - 1]}</span>
                    <div>
                      <strong>{eraDef.name}</strong>
                      <div className="tiny muted">
                        {eraDef.period}
                        {eraNum > 1 ? ` · Advance: ${fmtCost(eraDef.cost)}` : ' · Starting Era'}
                      </div>
                    </div>
                  </header>

                  <div className="techtree-section-label">Buildings</div>
                  <div className="techtree-items">
                    {buildingsInEra.map((b) => {
                      const isBuilt = isViewingOwnCiv && builtTypes?.has(b.id);
                      const customName =
                        b.id === 'castle'
                          ? civ.castleName
                          : b.id === 'mandir'
                            ? civ.templeName
                            : b.id === 'wonder'
                              ? civ.wonderName
                              : b.name;
                      return (
                        <div
                          key={b.id}
                          className={`techtree-node building ${isBuilt ? 'done' : ''} ${b.isWonder || b.isCastle ? 'unique' : ''}`}
                          title={b.description}
                        >
                          <div className="techtree-node-top">
                            <span className="techtree-node-name">
                              <BuildingEmblem type={b.id} size={15} />
                              <strong>{customName}</strong>
                            </span>
                            <span className="techtree-cost">{fmtCost(b.cost)}</span>
                          </div>
                          <div className="tiny muted">
                            {b.id === 'wonder' ? civ.wonderSubtitle : b.subtitle} · {b.hp} HP
                            {b.garrisonCapacity ? ` · Garrison ${b.garrisonCapacity}` : ''}
                            {isBuilt ? ' · ✓ Built' : ''}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="techtree-section-label">Units</div>
                  <div className="techtree-items">
                    {unitsInEra.map((u) => {
                      const isUnique = u.civOnly === selectedCiv;
                      return (
                        <div
                          key={u.id}
                          className={`techtree-node unit ${isUnique ? 'unique' : ''}`}
                          title={u.description}
                        >
                          <div className="techtree-node-top">
                            <span className="techtree-node-name">
                              <UnitEmblem type={u.id} size={15} />
                              <strong>
                                {isUnique ? '★ ' : ''}
                                {u.name}
                              </strong>
                            </span>
                            <span className="techtree-cost">{fmtCost(u.cost)}</span>
                          </div>
                          <div className="tiny muted">
                            HP {u.hp} · ATK {u.attack} · ARM {u.meleeArmor}/{u.pierceArmor}
                            {u.range > 1.5 ? ` · RNG ${u.range}` : ''}
                            {u.ability ? ` · ★ ${ABILITIES[u.ability].name}` : ''}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {techsInEra.length > 0 && (
                    <>
                      <div className="techtree-section-label">Technologies</div>
                      <div className="techtree-items">
                        {techsInEra.map((t) => {
                          const researched = isViewingOwnCiv && activePlayer?.techs.includes(t.id);
                          return (
                            <div
                              key={t.id}
                              className={`techtree-node tech ${researched ? 'done' : ''}`}
                              title={t.description}
                            >
                              <div className="techtree-node-top">
                                <strong>
                                  {researched ? '✓ ' : '⚙ '}
                                  {t.name}
                                </strong>
                                <span className="techtree-cost">{fmtCost(t.cost)}</span>
                              </div>
                              <div className="tiny muted">{t.shortEffect}</div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
