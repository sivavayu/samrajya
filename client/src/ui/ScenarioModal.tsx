import React from 'react';
import { CIVILIZATIONS, type ScenarioDefinition } from '@samrajya/shared';
import { CivCrest } from './HudIcons';

interface ScenarioModalProps {
  scenario: ScenarioDefinition;
  completed?: boolean;
  onStartSolo: (sideIndex: number) => void;
  onClose: () => void;
}

const ART_BASE = `${import.meta.env.BASE_URL}art/`;

export const SCENARIO_ART: Record<string, string> = {
  tarain_1192: `${ART_BASE}scenario-tarain.jpg`,
  raichur_1520: `${ART_BASE}scenario-raichur.jpg`,
  panipat_1526: `${ART_BASE}scenario-panipat.jpg`,
  pratapgad_1659: `${ART_BASE}scenario-pratapgad.jpg`,
  learn_1_orugallu: `${ART_BASE}hero-keyart.jpg`,
  learn_2_kaveri: `${ART_BASE}scenario-raichur.jpg`,
  learn_3_taragarh: `${ART_BASE}scenario-tarain.jpg`,
  learn_4_sahyadri: `${ART_BASE}scenario-pratapgad.jpg`,
  learn_5_agra: `${ART_BASE}scenario-panipat.jpg`,
  vet_1_warangal: `${ART_BASE}hero-keyart.jpg`,
  vet_2_srivijaya: `${ART_BASE}scenario-raichur.jpg`,
  vet_3_chittor: `${ART_BASE}scenario-tarain.jpg`,
  vet_4_talikota: `${ART_BASE}scenario-panipat.jpg`,
  vet_5_surat: `${ART_BASE}scenario-pratapgad.jpg`,
};

export const ScenarioModal: React.FC<ScenarioModalProps> = ({
  scenario,
  completed,
  onStartSolo,
  onClose,
}) => {
  const isQuestCampaign = scenario.track === 'beginner' || scenario.track === 'veteran';
  const protagonist = scenario.sides[0];
  const protagonistCiv = CIVILIZATIONS[protagonist.civ];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel scenario-modal" onClick={(e) => e.stopPropagation()}>
        <div
          className="scenario-modal-hero"
          style={{ backgroundImage: `url(${SCENARIO_ART[scenario.id] || `${ART_BASE}hero-keyart.jpg`})` }}
        >
          <div className="scenario-art-vignette" />
          <div className="scenario-modal-hero-text">
            <div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <span className="pill">{scenario.year} · {scenario.location}</span>
                {scenario.difficultyBadge && (
                  <span className={`pill ${scenario.track === 'veteran' ? 'pill-crimson' : 'pill-emerald'}`}>
                    {scenario.difficultyBadge}
                  </span>
                )}
                {scenario.estimatedMinutes && (
                  <span className="pill subtle-pill">⏱ {scenario.estimatedMinutes}</span>
                )}
                {completed && <span className="pill pill-emerald">✓ Conquered</span>}
              </div>
              <h2 style={{ marginTop: 6 }}>{scenario.title}</h2>
            </div>
            <button className="btn-ghost" onClick={onClose}>
              ✕ Close
            </button>
          </div>
        </div>

        <div className="scenario-body">
          <p className="lead">{scenario.briefing}</p>

          {scenario.teaches && scenario.teaches.length > 0 && (
            <div className="campaign-skills-row" style={{ marginBottom: 12 }}>
              <strong className="tiny gold-text" style={{ marginRight: 4 }}>
                {scenario.track === 'beginner' ? 'SKILLS LEARNED:' : 'MASTER CHALLENGES:'}
              </strong>
              {scenario.teaches.map((t, i) => (
                <span key={i} className="skill-chip">
                  ✦ {t}
                </span>
              ))}
            </div>
          )}

          {scenario.quests && scenario.quests.length > 0 && (
            <div className="scenario-callout quest-preview-box">
              <strong>Mission Quests ({scenario.quests.length}):</strong>
              <ul className="quest-preview-list">
                {scenario.quests.map((q) => (
                  <li key={q.id}>
                    <strong>
                      {q.optional ? '★ ' : '◆ '}
                      {q.title}
                    </strong>
                    <span className="muted"> — {q.description}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="scenario-callout gold">
            <strong>Commander’s Tactical Tip:</strong> {scenario.tacticalTip}
          </div>

          <div className="scenario-callout">
            <strong>Historical Chronicle:</strong> {scenario.historicalOutcome}
          </div>

          {isQuestCampaign ? (
            <div className="campaign-launch-bar">
              <div className="side-header">
                <CivCrest civ={protagonist.civ} color={protagonist.color} size={34} />
                <div>
                  <strong>
                    Command {protagonist.label} ({protagonistCiv.name})
                  </strong>
                  <div className="muted small">
                    Lead {protagonist.rulerName} · Era {['I', 'II', 'III', 'IV'][protagonist.startEra - 1]} Start
                    {scenario.sides[1]
                      ? ` · vs. ${scenario.sides[1].label} (${CIVILIZATIONS[scenario.sides[1].civ].name})`
                      : ''}
                  </div>
                </div>
              </div>
              <button className="btn-primary large" onClick={() => onStartSolo(0)}>
                ⚔ Launch Campaign Mission
              </button>
            </div>
          ) : (
            <>
              <h3 style={{ marginTop: 14 }}>Choose Your Side (Solo vs. AI)</h3>
              <div className="scenario-sides">
                {scenario.sides.map((side, idx) => {
                  const civ = CIVILIZATIONS[side.civ];
                  return (
                    <div key={side.slotIndex} className="side-card">
                      <div className="side-header">
                        <span className="color-dot" style={{ background: side.color }} />
                        <div>
                          <strong>{side.label}</strong>
                          <div className="muted small">
                            {side.rulerName} · {civ.name} (Era {side.startEra})
                          </div>
                        </div>
                      </div>
                      <p className="small muted">{civ.summary}</p>
                      <button
                        className="btn-primary"
                        onClick={() => onStartSolo(idx)}
                      >
                        Command {side.label}
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
