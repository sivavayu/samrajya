import React, { useState } from 'react';
import {
  CIVILIZATIONS,
  CIVILIZATION_LIST,
  MAP_PRESET_LIST,
  PLAYER_COLORS,
  SCENARIO_LIST,
  type CivId,
  type ClientMessage,
  type LobbyRoomState,
} from '@samrajya/shared';
import { isLocalOrLanHost, resolveMultiplayerTarget } from '../net/clientNet';

interface ChatEntry {
  senderName: string;
  senderColor: string;
  text: string;
  time: number;
}

interface LobbyViewProps {
  room: LobbyRoomState;
  playerId: number;
  chat: ChatEntry[];
  onSendWs: (msg: ClientMessage) => void;
  onLeave: () => void;
  onOpenCodex: () => void;
}

export const LobbyView: React.FC<LobbyViewProps> = ({
  room,
  playerId,
  chat,
  onSendWs,
  onLeave,
  onOpenCodex,
}) => {
  const [chatText, setChatText] = useState('');
  const [copied, setCopied] = useState(false);

  const isHost = room.hostPlayerId === playerId;
  const isLocalHost = isLocalOrLanHost();
  const baseHref = `${window.location.origin}${window.location.pathname}`;
  const serverTarget = resolveMultiplayerTarget();
  const shareUrl = serverTarget.isCustom
    ? `${baseHref}?room=${room.roomCode}&server=${encodeURIComponent(serverTarget.httpBase)}`
    : `${baseHref}?room=${room.roomCode}`;
  const lanUrl =
    isLocalHost && room.lanAddresses.length > 0
      ? `http://${room.lanAddresses[0]}:${window.location.port || room.serverPort}/?room=${room.roomCode}`
      : null;

  const copyText = (text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const mySlot = room.slots.find((s) => s.playerId === playerId);
  const occupiedCount = room.slots.filter((s) => s.occupied).length;

  return (
    <div className="lobby-shell">
      <header className="lobby-topbar">
        <div>
          <span className="pill">Multiplayer & LAN War Room</span>
          <h1>
            Room Code: <span className="room-code-badge">{room.roomCode}</span>
          </h1>
        </div>
        <div className="lobby-top-actions">
          <button className="btn-secondary" onClick={() => copyText(shareUrl)}>
            {copied ? '✓ Invite Link Copied!' : 'Copy Join URL'}
          </button>
          <button className="btn-secondary" onClick={onOpenCodex}>
            Historical Codex
          </button>
          <button className="btn-ghost" onClick={onLeave}>
            Leave Room
          </button>
        </div>
      </header>

      {lanUrl ? (
        <div className="lan-banner">
          <span>
            <strong>Local Wi-Fi / LAN Play:</strong> Friends on your network can open{' '}
            <code>{lanUrl}</code> or enter code <strong>{room.roomCode}</strong>.
          </span>
          <button className="btn-small" onClick={() => copyText(lanUrl)}>
            Copy LAN URL
          </button>
        </div>
      ) : (
        <div className="lan-banner">
          <span>
            <strong>Browser Invite Ready:</strong> Share code <strong>{room.roomCode}</strong> or
            send <code>{shareUrl}</code> so friends can join right in their browser with zero install.
          </span>
          <button className="btn-small" onClick={() => copyText(shareUrl)}>
            {copied ? '✓ Copied!' : 'Copy Invite Link'}
          </button>
        </div>
      )}

      <div className="lobby-grid">
        <section className="panel lobby-players">
          <div className="panel-head">
            <h2>Empires & Alliances ({occupiedCount}/8)</h2>
            <span className="muted small">1v1 · 2v2 · Co-op vs AI · FFA</span>
          </div>

          <div className="slots-list">
            {room.slots.map((slot) => {
              const canEdit = isHost || slot.playerId === playerId;
              const civDef = CIVILIZATIONS[slot.civ];
              return (
                <div
                  key={slot.slotId}
                  className={`slot-row ${slot.occupied ? 'occupied' : 'empty'} ${
                    slot.playerId === playerId ? 'is-me' : ''
                  }`}
                >
                  {slot.occupied ? (
                    <>
                      <div className="slot-identity">
                        <button
                          className="color-picker-dot"
                          style={{ background: slot.color }}
                          disabled={!canEdit}
                          title="Cycle banner color"
                          onClick={() => {
                            const idx = PLAYER_COLORS.indexOf(slot.color);
                            const next = PLAYER_COLORS[(idx + 1) % PLAYER_COLORS.length];
                            onSendWs({ type: 'update_slot', slotId: slot.slotId, color: next });
                          }}
                        />
                        <div>
                          <strong>
                            {slot.name} {slot.isHost ? '♛' : ''}
                          </strong>
                          <div className="muted tiny">
                            {slot.isAI ? `AI (${slot.aiDifficulty})` : slot.connected ? 'Human' : 'Reconnecting...'}
                          </div>
                        </div>
                      </div>

                      <select
                        value={slot.civ}
                        disabled={!canEdit}
                        title={civDef.summary}
                        onChange={(e) =>
                          onSendWs({
                            type: 'update_slot',
                            slotId: slot.slotId,
                            civ: e.target.value as CivId,
                          })
                        }
                      >
                        {CIVILIZATION_LIST.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>

                      <select
                        value={slot.team}
                        disabled={!canEdit}
                        onChange={(e) =>
                          onSendWs({
                            type: 'update_slot',
                            slotId: slot.slotId,
                            team: Number(e.target.value),
                          })
                        }
                      >
                        {[1, 2, 3, 4].map((t) => (
                          <option key={t} value={t}>
                            Team {t}
                          </option>
                        ))}
                      </select>

                      <div className="slot-controls">
                        {slot.isAI && isHost ? (
                          <>
                            <button
                              className="btn-small"
                              onClick={() =>
                                onSendWs({
                                  type: 'update_slot',
                                  slotId: slot.slotId,
                                  action: 'cycle_ai_diff',
                                })
                              }
                            >
                              {slot.aiDifficulty.toUpperCase()}
                            </button>
                            <button
                              className="btn-small danger"
                              onClick={() =>
                                onSendWs({
                                  type: 'update_slot',
                                  slotId: slot.slotId,
                                  action: 'remove_ai',
                                })
                              }
                            >
                              ✕
                            </button>
                          </>
                        ) : (
                          <span className={`ready-pill ${slot.ready ? 'yes' : ''}`}>
                            {slot.ready ? 'Ready' : 'Waiting'}
                          </span>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="slot-open-row">
                      <span className="muted">Open Slot {slot.slotId + 1}</span>
                      {isHost && (
                        <button
                          className="btn-small"
                          onClick={() =>
                            onSendWs({
                              type: 'update_slot',
                              slotId: slot.slotId,
                              action: 'add_ai',
                            })
                          }
                        >
                          + Add AI Bot
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {mySlot && (
            <div className="civ-preview-bar">
              <strong>{CIVILIZATIONS[mySlot.civ].name}</strong> —{' '}
              <span className="gold-text">{CIVILIZATIONS[mySlot.civ].motto}</span>
              <ul className="tiny-list">
                {CIVILIZATIONS[mySlot.civ].highlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <aside className="lobby-sidebar">
          <div className="panel">
            <h2>Battle Configuration</h2>

            <label className="field-label">Game Mode</label>
            <div className="segmented">
              <button
                className={room.mode === 'skirmish' ? 'active' : ''}
                disabled={!isHost}
                onClick={() => onSendWs({ type: 'update_room_settings', mode: 'skirmish' })}
              >
                Indian Skirmish
              </button>
              <button
                className={room.mode === 'scenario' ? 'active' : ''}
                disabled={!isHost}
                onClick={() =>
                  onSendWs({
                    type: 'update_room_settings',
                    mode: 'scenario',
                    scenarioId: room.scenarioId || 'panipat_1526',
                  })
                }
              >
                Historical Scenario
              </button>
            </div>

            {room.mode === 'skirmish' ? (
              <>
                <label className="field-label">Indian Map Region</label>
                <select
                  value={room.mapPreset}
                  disabled={!isHost}
                  onChange={(e) =>
                    onSendWs({
                      type: 'update_room_settings',
                      mapPreset: e.target.value as LobbyRoomState['mapPreset'],
                    })
                  }
                >
                  {MAP_PRESET_LIST.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.region})
                    </option>
                  ))}
                </select>

                <label className="field-label">Map Size</label>
                <div className="segmented">
                  {(['small', 'medium', 'large'] as const).map((sz) => (
                    <button
                      key={sz}
                      className={room.mapSize === sz ? 'active' : ''}
                      disabled={!isHost}
                      onClick={() => onSendWs({ type: 'update_room_settings', mapSize: sz })}
                    >
                      {sz[0].toUpperCase() + sz.slice(1)}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <label className="field-label">Historical Conquest Battle</label>
                <select
                  value={room.scenarioId || 'panipat_1526'}
                  disabled={!isHost}
                  onChange={(e) =>
                    onSendWs({
                      type: 'update_room_settings',
                      scenarioId: e.target.value as LobbyRoomState['scenarioId'],
                    })
                  }
                >
                  {SCENARIO_LIST.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title} ({s.year})
                    </option>
                  ))}
                </select>
              </>
            )}

            <label className="field-label">Match Pacing</label>
            <div className="segmented">
              <button
                className={room.pace === 'blitz' ? 'active' : ''}
                disabled={!isHost}
                onClick={() => onSendWs({ type: 'update_room_settings', pace: 'blitz' })}
              >
                Blitz (15-min)
              </button>
              <button
                className={room.pace === 'classic' ? 'active' : ''}
                disabled={!isHost}
                onClick={() => onSendWs({ type: 'update_room_settings', pace: 'classic' })}
              >
                Classic Pace
              </button>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={room.allowAiTakeover}
                disabled={!isHost}
                onChange={(e) =>
                  onSendWs({
                    type: 'update_room_settings',
                    allowAiTakeover: e.target.checked,
                  })
                }
              />
              <span>AI Commander takeover on disconnect</span>
            </label>

            <div className="lobby-start-bar">
              {mySlot && !isHost && (
                <button
                  className="btn-secondary full"
                  onClick={() =>
                    onSendWs({
                      type: 'update_slot',
                      slotId: mySlot.slotId,
                      ready: !mySlot.ready,
                    })
                  }
                >
                  {mySlot.ready ? 'Cancel Ready' : 'Mark Ready'}
                </button>
              )}
              {isHost ? (
                <button
                  className="btn-primary full"
                  onClick={() => onSendWs({ type: 'start_game' })}
                >
                  Sound the Conch — Launch Match
                </button>
              ) : (
                <div className="muted small center">Waiting for host to launch match...</div>
              )}
            </div>
          </div>

          <div className="panel lobby-chat">
            <h3>War Room Chat</h3>
            <div className="chat-log">
              {chat.map((c, idx) => (
                <div key={idx} className="chat-line">
                  <strong style={{ color: c.senderColor }}>{c.senderName}: </strong>
                  <span>{c.text}</span>
                </div>
              ))}
              {chat.length === 0 && (
                <div className="muted small">Coordinate alliances or pick civs here.</div>
              )}
            </div>
            <form
              className="chat-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (!chatText.trim()) return;
                onSendWs({ type: 'chat', text: chatText });
                setChatText('');
              }}
            >
              <input
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Send message..."
              />
              <button type="submit" className="btn-small">
                Send
              </button>
            </form>
          </div>
        </aside>
      </div>
    </div>
  );
};
