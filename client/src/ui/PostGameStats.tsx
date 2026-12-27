import React, { useState } from 'react';
import { CIVILIZATIONS, ERAS, type GameSnapshot } from '@samrajya/shared';

interface PostGameStatsProps {
  snapshot: GameSnapshot;
  viewerPlayerId: number;
  nextCampaignTitle?: string;
  onNextCampaign?: () => void;
  onReplayMission?: () => void;
  onReturnToMenu: () => void;
}

type GraphMetric = 'totalScore' | 'ecoScore' | 'armyScore' | 'resourcesTotal' | 'pop';

const METRICS: Array<{ id: GraphMetric; label: string }> = [
  { id: 'totalScore', label: 'Total Score' },
  { id: 'ecoScore', label: 'Economy' },
  { id: 'armyScore', label: 'Military' },
  { id: 'resourcesTotal', label: 'Resources Gathered' },
  { id: 'pop', label: 'Population' },
];

export const PostGameStats: React.FC<PostGameStatsProps> = ({
  snapshot,
  viewerPlayerId,
  nextCampaignTitle,
  onNextCampaign,
  onReplayMission,
  onReturnToMenu,
}) => {
  const [metric, setMetric] = useState<GraphMetric>('totalScore');
  const me = snapshot.players.find((p) => p.id === viewerPlayerId);
  const won = me && snapshot.winnerTeam === me.team;

  const samples = snapshot.timeline.length > 0 ? snapshot.timeline : [];
  const maxTime = Math.max(15, samples[samples.length - 1]?.timeSec ?? 15);
  let maxVal = 100;
  for (const s of samples) {
    for (const p of snapshot.players) {
      const v = s.players[p.id]?.[metric] ?? 0;
      if (v > maxVal) maxVal = v;
    }
  }

  const W = 640;
  const H = 220;
  const padL = 48;
  const padB = 26;
  const padT = 16;
  const padR = 16;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const fmtTime = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-panel postgame-modal">
        <div className="postgame-banner">
          <div className={`victory-title ${won ? 'win' : 'loss'}`}>
            {won ? '★ VICTORY — SAMRAJYA TRIUMPHANT ★' : 'DEFEAT — THE CITADEL HAS FALLEN'}
          </div>
          <p className="muted">
            {snapshot.victoryReason ?? `Team ${snapshot.winnerTeam} claimed supremacy`} · Duration{' '}
            {fmtTime(snapshot.timeSec)}
          </p>
        </div>

        <div className="codex-tabs" style={{ marginBottom: 10 }}>
          {METRICS.map((m) => (
            <button
              key={m.id}
              className={`tab-btn ${metric === m.id ? 'active' : ''}`}
              onClick={() => setMetric(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="graph-box">
          <svg viewBox={`0 0 ${W} ${H}`} className="timeline-svg">
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const y = padT + plotH * (1 - frac);
              return (
                <g key={frac}>
                  <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="rgba(255,255,255,0.08)" />
                  <text x={padL - 6} y={y + 4} textAnchor="end" fill="#a89f91" fontSize="10">
                    {Math.round(maxVal * frac)}
                  </text>
                </g>
              );
            })}
            {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
              const x = padL + plotW * frac;
              return (
                <text key={frac} x={x} y={H - 6} textAnchor="middle" fill="#a89f91" fontSize="10">
                  {fmtTime(maxTime * frac)}
                </text>
              );
            })}

            {snapshot.players.map((p) => {
              const pts = samples
                .map((s) => {
                  const x = padL + (s.timeSec / maxTime) * plotW;
                  const val = s.players[p.id]?.[metric] ?? 0;
                  const y = padT + plotH * (1 - val / maxVal);
                  return `${x.toFixed(1)},${y.toFixed(1)}`;
                })
                .join(' ');
              return (
                <polyline
                  key={p.id}
                  fill="none"
                  stroke={p.color}
                  strokeWidth={p.id === viewerPlayerId ? 3 : 2}
                  points={pts}
                />
              );
            })}
          </svg>
        </div>

        <div className="stats-table-wrap">
          <table className="stats-table">
            <thead>
              <tr>
                <th>Empire</th>
                <th>Team</th>
                <th>Era</th>
                <th>Total Res</th>
                <th>Trade / Chauth</th>
                <th>Units K / L</th>
                <th>Bldgs Razed</th>
                <th>Peak Pop</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.players.map((p) => {
                const g = p.stats.resourcesGathered;
                const totalRes = Math.round(g.food + g.wood + g.gold + g.stone);
                return (
                  <tr key={p.id} className={p.id === viewerPlayerId ? 'highlight-row' : ''}>
                    <td>
                      <span className="color-dot" style={{ background: p.color }} />{' '}
                      <strong>{p.name}</strong>{' '}
                      <span className="muted small">({CIVILIZATIONS[p.civ].name})</span>
                    </td>
                    <td>Team {p.team}</td>
                    <td>{ERAS[p.stats.eraReached].name}</td>
                    <td>{totalRes}</td>
                    <td>
                      {Math.round(p.stats.tradeGoldEarned)}g
                      {p.stats.chauthLooted > 0 ? ` / ${Math.round(p.stats.chauthLooted)} Chauth` : ''}
                    </td>
                    <td>
                      {p.stats.unitsKilled} / {p.stats.unitsLost}
                    </td>
                    <td>{p.stats.buildingsRazed}</td>
                    <td>{p.stats.peakPop}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="modal-footer" style={{ gap: 10 }}>
          {onReplayMission && !won && (
            <button className="btn-secondary" onClick={onReplayMission}>
              ↺ Retry Mission
            </button>
          )}
          {won && onNextCampaign && nextCampaignTitle && (
            <button className="btn-primary" onClick={onNextCampaign}>
              Next Campaign: {nextCampaignTitle} →
            </button>
          )}
          <button className={won && onNextCampaign ? 'btn-secondary' : 'btn-primary'} onClick={onReturnToMenu}>
            Return to Imperial Court
          </button>
        </div>
      </div>
    </div>
  );
};
