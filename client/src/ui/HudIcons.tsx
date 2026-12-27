import React from 'react';
import { BUILDINGS, UNITS, type BuildingTypeId, type CivId, type ResourceType, type UnitTypeId } from '@samrajya/shared';

export const CivCrest: React.FC<{ civ: CivId; color: string; size?: number }> = ({
  civ,
  color,
  size = 22,
}) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" style={{ flexShrink: 0 }}>
    <circle cx="14" cy="14" r="12.5" fill="rgba(16,12,8,0.85)" stroke={color} strokeWidth="1.8" />
    {civ === 'chola' && (
      <>
        <circle cx="14" cy="14" r="6" stroke="#ffd54f" strokeWidth="1.5" />
        <path d="M14 5V23M5 14H23M8 8L20 20M20 8L8 20" stroke="#ffd54f" strokeWidth="1.2" />
      </>
    )}
    {civ === 'rajput' && (
      <>
        <circle cx="14" cy="12" r="4.5" fill="#f2b84b" />
        <path d="M7 20L21 8M21 20L7 8" stroke="#ffe7a8" strokeWidth="1.7" strokeLinecap="round" />
      </>
    )}
    {civ === 'sultanate' && (
      <>
        <path
          d="M17.5 8.5C15.8 7.4 13.5 7.4 11.7 8.7C9.1 10.6 8.8 14.3 10.7 16.9C12.6 19.4 16 19.8 18.2 18.3C15.5 18.4 13.2 16.6 13.0 13.9C12.8 11.2 14.8 8.9 17.5 8.5Z"
          fill="#63d2c0"
        />
        <circle cx="17.8" cy="13.5" r="1.6" fill="#ffd96b" />
      </>
    )}
    {civ === 'vijayanagara' && (
      <>
        <path d="M14 6L18 14L14 22L10 14Z" fill="#f0c44d" />
        <path d="M7 16C10 13 18 13 21 16" stroke="#ffd96b" strokeWidth="1.8" strokeLinecap="round" />
      </>
    )}
    {civ === 'mughal' && (
      <>
        <circle cx="14" cy="14" r="5" fill="#e2b84a" />
        <path d="M14 5L15.4 9H12.6L14 5ZM14 23L15.4 19H12.6L14 23ZM5 14L9 12.6V15.4L5 14ZM23 14L19 12.6V15.4L23 14Z" fill="#ffd96b" />
      </>
    )}
    {civ === 'maratha' && (
      <>
        <line x1="9" y1="6" x2="9" y2="22" stroke="#ffe599" strokeWidth="1.8" />
        <path d="M9 7L21 10L16 13L21 16L9 17Z" fill="#f08218" stroke="#ffd066" strokeWidth="1" />
      </>
    )}
    {civ === 'kakatiya' && (
      <>
        {/* Iconic Kakatiya Kala Thoranam Stone Archway Crest */}
        <path d="M8.5 21V11.5M19.5 21V11.5" stroke="#f0b844" strokeWidth="2.1" strokeLinecap="round" />
        <path d="M6.5 11.5H21.5M7.5 9.2H20.5" stroke="#ffd873" strokeWidth="1.7" strokeLinecap="round" />
        <path d="M11 9.2C11 6.8 17 6.8 17 9.2" stroke="#f0b844" strokeWidth="1.5" fill="none" />
        <circle cx="14" cy="6.6" r="1.3" fill="#ff5a52" />
      </>
    )}
  </svg>
);

export const ResourceIcon: React.FC<{ type: ResourceType | 'pop'; size?: number }> = ({
  type,
  size = 16,
}) => {
  if (type === 'food') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path d="M12 21V6" stroke="#f0c850" strokeWidth="2" strokeLinecap="round" />
        <path d="M12 16C9 15 7 13 7 10C10 10 12 12 12 16Z" fill="#f0c850" />
        <path d="M12 13C15 12 17 10 17 7C14 7 12 9 12 13Z" fill="#ffd96b" />
        <path d="M12 9C9.5 8 8 6 8 3.5C10.5 4 12 6 12 9Z" fill="#ffe794" />
        <path d="M12 9C14.5 8 16 6 16 3.5C13.5 4 12 6 12 9Z" fill="#f0c850" />
      </svg>
    );
  }
  if (type === 'wood') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <rect x="3" y="12" width="18" height="6" rx="3" fill="#8b5a2b" stroke="#c68f52" strokeWidth="1.4" />
        <rect x="5" y="6" width="14" height="6" rx="3" fill="#a8703b" stroke="#d9a566" strokeWidth="1.4" />
        <circle cx="6.5" cy="15" r="2" fill="#d9a566" />
        <circle cx="8" cy="9" r="1.8" fill="#ebd09e" />
      </svg>
    );
  }
  if (type === 'gold') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="9" fill="#e6a825" stroke="#fff0a6" strokeWidth="1.8" />
        <circle cx="12" cy="12" r="6" fill="none" stroke="#8a5609" strokeWidth="1.2" />
        <path d="M12 7.5L13.6 10.6L17 11.1L14.5 13.5L15.1 16.8L12 15.2L8.9 16.8L9.5 13.5L7 11.1L10.4 10.6L12 7.5Z" fill="#fff3b0" />
      </svg>
    );
  }
  if (type === 'stone') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <polygon points="4,16 8,7 17,6 21,14 16,19 7,19" fill="#9c958a" stroke="#d9d3c7" strokeWidth="1.4" />
        <polygon points="8,7 17,6 15,12 7,12" fill="#c7c1b6" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <circle cx="9" cy="8" r="3.2" fill="#e8c882" />
      <path d="M4 19C4 15.5 6.2 13.5 9 13.5C11.8 13.5 14 15.5 14 19" fill="#d4a037" />
      <circle cx="16.5" cy="9.5" r="2.5" fill="#d4b472" />
      <path d="M13 19C13.3 16.4 14.8 14.8 16.8 14.8C19 14.8 20.5 16.4 20.5 19" fill="#a87a24" />
    </svg>
  );
};

export const UnitEmblem: React.FC<{ type: UnitTypeId; size?: number }> = ({ type, size = 20 }) => {
  const def = UNITS[type];
  if (def.branch === 'nauka') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path d="M4 16L7 20H17L20 16H4Z" fill="#9c6838" stroke="#e2b478" strokeWidth="1.2" />
        <line x1="12" y1="5" x2="12" y2="16" stroke="#d8b06a" strokeWidth="1.6" />
        <path d="M12 5L19 13.5H12V5Z" fill="#f5e9cc" stroke="#e6b84c" strokeWidth="1" />
        <path d="M12 7L7 14H12V7Z" fill="#e6b84c" opacity="0.85" />
      </svg>
    );
  }
  if (def.isHerdable || def.isHuntable) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <ellipse cx="11.5" cy="13" rx="6" ry="4.5" fill="#ede4ce" stroke="#b4a68e" strokeWidth="1.2" />
        <circle cx="17.5" cy="11.5" r="2.6" fill="#5e5246" />
        <line x1="8" y1="17" x2="8" y2="20" stroke="#5e5246" strokeWidth="1.6" />
        <line x1="14.5" y1="17" x2="14.5" y2="20" stroke="#5e5246" strokeWidth="1.6" />
      </svg>
    );
  }
  if (def.branch === 'gajabala') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <ellipse cx="11" cy="13" rx="7" ry="5" fill="#8b867f" />
        <circle cx="17" cy="11" r="3.8" fill="#7c7770" />
        <path d="M20 12C22 14 21 17 19 17" stroke="#7c7770" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M19 13L22.5 11" stroke="#fff5d6" strokeWidth="1.8" strokeLinecap="round" />
        <rect x="7" y="5" width="8" height="4.5" rx="1" fill="#e6b84c" />
      </svg>
    );
  }
  if (def.branch === 'ashvarohi' || type === 'zamburak') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path d="M5 17C5 13 8 11 12 11L15 6L19 8L17 12L17 18" stroke="#e6b84c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M6 19L19 6" stroke="#f0f6ff" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (def.branch === 'yantra') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path d="M5 14L19 9L20 12L6 16.5Z" fill="#e0b044" />
        <circle cx="10" cy="17.5" r="3.5" stroke="#c8944a" strokeWidth="2" />
        <circle cx="20.5" cy="10" r="2.2" fill="#ff6a2b" />
      </svg>
    );
  }
  if (def.branch === 'dhanurdhar') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path d="M8 4C15 6 15 18 8 20" stroke="#e0a84c" strokeWidth="2.2" strokeLinecap="round" />
        <line x1="8" y1="4" x2="8" y2="20" stroke="#f0e4cc" strokeWidth="1" />
        <line x1="6" y1="12" x2="20" y2="12" stroke="#eef5ff" strokeWidth="1.8" />
        <polygon points="21,12 17,9.5 17,14.5" fill="#eef5ff" />
      </svg>
    );
  }
  if (def.canGather) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path d="M5 19L16 8" stroke="#b88446" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M12 5C16 5 19 8 19 12" stroke="#e8eff5" strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M6 19L18 5" stroke="#eef5ff" strokeWidth="2.3" strokeLinecap="round" />
      <path d="M8 14L12 18" stroke="#e6b84c" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="16.5" cy="16.5" r="4" fill="#c48a28" stroke="#ffe082" strokeWidth="1.4" />
    </svg>
  );
};

export const BuildingEmblem: React.FC<{ type: BuildingTypeId; size?: number }> = ({
  type,
  size = 18,
}) => {
  const def = BUILDINGS[type];
  if (type === 'bandar') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path d="M12 4V18M8 9H16" stroke="#e6b84c" strokeWidth="2" strokeLinecap="round" />
        <circle cx="12" cy="5.5" r="2" stroke="#ffd96b" strokeWidth="1.5" />
        <path d="M6 14C6 18 9 20 12 20C15 20 18 18 18 14" stroke="#7fe4ee" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  if (type === 'baoli') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <polygon points="12,3 21,12 12,21 3,12" fill="#8e775a" stroke="#e6c48a" strokeWidth="1.4" />
        <polygon points="12,7 17,12 12,17 7,12" fill="#32cdd1" />
      </svg>
    );
  }
  if (def.isFarm) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <polygon points="12,4 21,12 12,20 3,12" fill="#6e542a" stroke="#98c448" strokeWidth="1.4" />
        <path d="M7 12L12 7M9 15L15 9M12 17L17 12" stroke="#b8de52" strokeWidth="1.6" />
      </svg>
    );
  }
  if (type === 'wonder') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path d="M3 20H21V17H3V20Z" fill="#d9c6a3" stroke="#fff0b8" strokeWidth="1.1" />
        <path d="M7 17V12C7 8 12 5 12 5C12 5 17 8 17 12V17H7Z" fill="#f2c44e" stroke="#fff4c4" strokeWidth="1.2" />
        <line x1="12" y1="2.2" x2="12" y2="5.5" stroke="#fff2a8" strokeWidth="1.6" />
        <line x1="4.8" y1="17" x2="4.8" y2="9" stroke="#f5e6c8" strokeWidth="1.8" />
        <line x1="19.2" y1="17" x2="19.2" y2="9" stroke="#f5e6c8" strokeWidth="1.8" />
      </svg>
    );
  }
  if (type === 'castle') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path d="M3 20V8H6V11H9V6H11V9H13V6H15V11H18V8H21V20H3Z" fill="#9c8a74" stroke="#f0d9a8" strokeWidth="1.3" />
        <path d="M10 20V14.5C10 13.2 14 13.2 14 14.5V20H10Z" fill="#3b2615" />
      </svg>
    );
  }
  if (def.isFortification) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path d="M5 20V8H8V11H11V8H13V11H16V8H19V20H5Z" fill="#b8a890" stroke="#f0d9a8" strokeWidth="1.3" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <path d="M4 20V12H20V20H4Z" fill="#b89872" stroke="#ecd3a0" strokeWidth="1.2" />
      <path d="M6 12C6 7.5 12 4 12 4C12 4 18 7.5 18 12H6Z" fill="#e6b84c" />
      <line x1="12" y1="2" x2="12" y2="5" stroke="#ffe794" strokeWidth="1.6" />
    </svg>
  );
};
