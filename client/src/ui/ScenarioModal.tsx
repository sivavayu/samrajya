import React from 'react';
import { CIVILIZATIONS, type ScenarioDefinition } from '@samrajya/shared';

interface ScenarioModalProps {
  scenario: ScenarioDefinition;
  onStartSolo: (sideIndex: number) => void;
  onClose: () => void;
}

const ART_BASE = `${import.meta.env.BASE_URL}art/`;

const SCENARIO_ART: Record<string, string> = {
  tarain_1192: `${ART_BASE}scenario-tarain.jpg`,
  raichur_1520: `${ART_BASE}scenario-raichur.jpg`,
  panipat_1526: `${ART_BASE}scenario-panipat.jpg`,
  pratapgad_1659: `${ART_BASE}scenario-pratapgad.jpg`,
};

export const ScenarioModal: React.FC<ScenarioModalProps> = ({
  scenario,
  onStartSolo,
  onClose,
}) => {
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
              <span className="pill">{scenario.year} · {scenario.location}</span>
              <h2 style={{ marginTop: 6 }}>{scenario.title}</h2>
            </div>
            <button className="btn-ghost" onClick={onClose}>
              ✕ Close
            </button>
          </div>
        </div>

        <div className="scenario-body">
          <p className="lead">{scenario.briefing}</p>

          <div className="scenario-callout">
            <strong>Historical Context:</strong> {scenario.historicalOutcome}
          </div>

          <div className="scenario-callout gold">
            <strong>Commander’s Tactical Tip:</strong> {scenario.tacticalTip}
          </div>

          <div className="scenario-callout">
            <strong>Victory Objective:</strong> {scenario.objectiveSummary}
          </div>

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
        </div>
      </div>
    </div>
  );
};
