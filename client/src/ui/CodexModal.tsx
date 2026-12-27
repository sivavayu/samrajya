import React, { useMemo, useState } from 'react';
import {
  ABILITIES,
  BUILDING_LIST,
  CIVILIZATION_LIST,
  CODEX_ENTRIES,
  TECH_LIST,
  UNIT_LIST,
  type CodexEntry,
} from '@samrajya/shared';

interface CodexModalProps {
  onClose: () => void;
}

type CodexTab = 'all' | 'empires' | 'doctrine' | 'technology' | 'buildings' | 'battles' | 'roster';

export const CodexModal: React.FC<CodexModalProps> = ({ onClose }) => {
  const [tab, setTab] = useState<CodexTab>('all');
  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();

  const filteredEntries = useMemo(() => {
    return CODEX_ENTRIES.filter((entry: CodexEntry) => {
      if (tab !== 'all' && tab !== 'roster' && entry.category !== tab) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.subtitle.toLowerCase().includes(q) ||
        entry.summary.toLowerCase().includes(q) ||
        entry.tags.some((t) => t.toLowerCase().includes(q)) ||
        entry.details.some((d) => d.toLowerCase().includes(q))
      );
    });
  }, [tab, q]);

  const filteredUnits = useMemo(() => {
    if (!q) return UNIT_LIST;
    return UNIT_LIST.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.title.toLowerCase().includes(q) ||
        u.description.toLowerCase().includes(q) ||
        u.branch.toLowerCase().includes(q),
    );
  }, [q]);

  const filteredTechs = useMemo(() => {
    if (!q) return TECH_LIST;
    return TECH_LIST.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.shortEffect.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q),
    );
  }, [q]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel codex-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2>Historical Codex — Medieval India (750–1700 CE)</h2>
            <p className="muted">
              Empires, Chaturanga Doctrine, Wootz Steel, Eri Tanks, Baan Rockets & Great Battles
            </p>
          </div>
          <button className="btn-ghost" onClick={onClose}>
            ✕ Close
          </button>
        </div>

        <div className="codex-toolbar">
          <div className="codex-tabs">
            {(
              [
                ['all', 'All Chronicles'],
                ['empires', '6 Empires'],
                ['doctrine', 'Doctrine'],
                ['technology', 'Technologies'],
                ['buildings', 'Architecture'],
                ['battles', 'Battles'],
                ['roster', 'Units & Counters'],
              ] as Array<[CodexTab, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                className={`tab-btn ${tab === id ? 'active' : ''}`}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            type="text"
            className="codex-search"
            placeholder="Search Wootz, Eri, Baan, Tulughma, Maratha, Panipat..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="codex-body">
          {tab === 'roster' ? (
            <div className="codex-roster">
              <h3>Chaturanga + Gunpowder Unit Roster</h3>
              <div className="codex-grid">
                {filteredUnits.map((u) => (
                  <div key={u.id} className="codex-card compact">
                    <div className="codex-card-top">
                      <strong>{u.name}</strong>
                      <span className="pill">
                        Era {u.era} · {u.civOnly ? CIVILIZATION_LIST.find((c) => c.id === u.civOnly)?.name : u.branch}
                      </span>
                    </div>
                    <div className="muted small">{u.title}</div>
                    <p className="small">{u.description}</p>
                    <div className="stat-chips">
                      <span>HP {u.hp}</span>
                      <span>ATK {u.attack}</span>
                      <span>ARM {u.meleeArmor}/{u.pierceArmor}</span>
                      <span>RNG {u.range}</span>
                      {u.ability && <span className="gold-chip">Q: {ABILITIES[u.ability].name}</span>}
                    </div>
                  </div>
                ))}
              </div>

              <h3 style={{ marginTop: 18 }}>Buildings & Technologies Reference</h3>
              <div className="codex-grid">
                {filteredTechs.map((t) => (
                  <div key={t.id} className="codex-card compact">
                    <div className="codex-card-top">
                      <strong>{t.name}</strong>
                      <span className="pill">Era {t.era}</span>
                    </div>
                    <div className="gold-text small">{t.shortEffect}</div>
                    <p className="small">{t.description}</p>
                  </div>
                ))}
                {BUILDING_LIST.filter((b) => !q || b.name.toLowerCase().includes(q) || b.description.toLowerCase().includes(q)).map((b) => (
                  <div key={b.id} className="codex-card compact">
                    <div className="codex-card-top">
                      <strong>{b.name}</strong>
                      <span className="pill">Era {b.era} · {b.subtitle}</span>
                    </div>
                    <p className="small">{b.description}</p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="codex-grid">
              {filteredEntries.map((entry) => (
                <article key={entry.id} className="codex-card">
                  <div className="codex-card-top">
                    <h3>{entry.title}</h3>
                    <span className="pill">{entry.eraOrDate}</span>
                  </div>
                  <div className="gold-text small">{entry.subtitle}</div>
                  <p>{entry.summary}</p>
                  <ul>
                    {entry.details.map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                </article>
              ))}
              {filteredEntries.length === 0 && (
                <p className="muted">No codex entries matched “{query}”.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
