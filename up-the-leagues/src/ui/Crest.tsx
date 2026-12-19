import { useId } from 'react';
import type { Club } from '../game/types';
import { luminance } from '../game/world';

const SHAPES = [
  'M10 8 H90 V55 C90 85 70 104 50 115 C30 104 10 85 10 55 Z',
  'M12 8 H88 V70 Q88 108 50 115 Q12 108 12 70 Z',
  'M10 14 L30 7 L50 14 L70 7 L90 14 V60 C90 88 68 106 50 115 C32 106 10 88 10 60 Z',
  'M50 10 A50 50 0 1 1 49.9 10 Z',
];

function Emblem({ kind, color }: { kind: Club['crest']['emblem']; color: string }) {
  switch (kind) {
    case 'star':
      return <polygon points="0,-13 3.8,-4 13,-4 5.6,2 8.5,11.5 0,5.8 -8.5,11.5 -5.6,2 -13,-4 -3.8,-4" fill={color} />;
    case 'ball':
      return (<g><circle r="12" fill="#fff" stroke={color} strokeWidth="2" /><polygon points="0,-5 4.8,-1.5 3,4 -3,4 -4.8,-1.5" fill={color} /></g>);
    case 'tower':
      return <path d="M-10 12 V-6 H-10 V-12 H-6 V-8 H-2 V-12 H2 V-8 H6 V-12 H10 V-6 V12 H3 V4 A3 3 0 0 0 -3 4 V12 Z" fill={color} />;
    case 'crown':
      return <path d="M-13 8 L-13 -8 L-6 0 L0 -12 L6 0 L13 -8 L13 8 Z" fill={color} />;
    case 'bird':
      return <path d="M-14 -2 C-8 -10 -2 -6 0 0 C2 -6 8 -10 14 -2 C8 -4 4 -1 2 4 L0 10 L-2 4 C-4 -1 -8 -4 -14 -2 Z" fill={color} />;
    case 'oak':
      return (<g fill={color}><circle cx="0" cy="-4" r="9" /><circle cx="-7" cy="0" r="6" /><circle cx="7" cy="0" r="6" /><rect x="-2" y="2" width="4" height="11" /></g>);
    case 'anchor':
      return (<g stroke={color} strokeWidth="3" fill="none" strokeLinecap="round"><circle cx="0" cy="-10" r="3" /><line x1="0" y1="-7" x2="0" y2="11" /><line x1="-6" y1="-3" x2="6" y2="-3" /><path d="M-11 3 Q-9 12 0 12 Q9 12 11 3" /></g>);
    case 'lion':
      return (<g fill={color}><circle r="11" /><circle r="6.5" fill="#fff" opacity="0.9" /><circle cx="-2.3" cy="-1" r="1.2" fill={color} /><circle cx="2.3" cy="-1" r="1.2" fill={color} /><path d="M-2 2.5 L2 2.5 L0 4.5 Z" fill={color} /></g>);
    default:
      return null;
  }
}

export function Crest({ club, size = 32 }: { club: Club; size?: number }) {
  const uid = useId().replace(/:/g, '');
  if (club.customBadge) {
    return <img src={club.customBadge} width={size} height={size * 1.2} className="crest" style={{ objectFit: 'contain' }} alt={`${club.name} badge`} />;
  }
  const { primary, secondary } = club.colors;
  const { shape, pattern, emblem, initials } = club.crest;
  const clip = `crest-${uid}`;
  const d = SHAPES[shape];
  const textColor = luminance(primary) > 0.6 ? '#111' : '#fff';
  const roundel = luminance(secondary) > 0.85 && luminance(primary) > 0.85 ? '#222' : secondary;
  const emblemColor = luminance(roundel) > 0.55 ? (luminance(primary) > 0.55 ? '#111' : primary) : '#fff';

  let fill;
  switch (pattern) {
    case 'stripes':
      fill = <>{[0, 1, 2, 3, 4].map((i) => <rect key={i} x={14 + i * 16} y="0" width="8" height="120" fill={secondary} />)}</>;
      break;
    case 'halves':
      fill = <rect x="50" y="0" width="50" height="120" fill={secondary} />;
      break;
    case 'chevron':
      fill = <path d="M0 40 L50 75 L100 40 L100 60 L50 95 L0 60 Z" fill={secondary} />;
      break;
    case 'cross':
      fill = <><rect x="42" y="0" width="16" height="120" fill={secondary} /><rect x="0" y="44" width="100" height="16" fill={secondary} /></>;
      break;
    case 'hoops':
      fill = <>{[0, 1, 2, 3].map((i) => <rect key={i} x="0" y={20 + i * 26} width="100" height="12" fill={secondary} />)}</>;
      break;
    case 'sash':
      fill = <path d="M0 20 L20 0 L100 90 L100 115 Z" fill={secondary} />;
      break;
    case 'quarters':
      fill = <><rect x="50" y="0" width="50" height="60" fill={secondary} /><rect x="0" y="60" width="50" height="60" fill={secondary} /></>;
      break;
    default:
      fill = null;
  }

  return (
    <svg width={size} height={size * 1.2} viewBox="0 0 100 120" className="crest" aria-label={`${club.name} crest`}>
      <defs>
        <clipPath id={clip}><path d={d} /></clipPath>
      </defs>
      <g clipPath={`url(#${clip})`}>
        <rect x="0" y="0" width="100" height="120" fill={primary} />
        {fill}
      </g>
      <path d={d} fill="none" stroke="#f3f1e7" strokeWidth="4" />
      <g transform="translate(50 50)">
        <circle r="19" fill={roundel} stroke="#f3f1e7" strokeWidth="2.5" />
        {emblem === 'none'
          ? <text y="6" textAnchor="middle" fontSize="15" fontWeight="800" fill={emblemColor} fontFamily="system-ui, sans-serif">{initials.slice(0, 3)}</text>
          : <Emblem kind={emblem} color={emblemColor} />}
      </g>
      {emblem !== 'none' && (
        <text x="50" y={shape === 3 ? 96 : 92} textAnchor="middle" fontSize="15" fontWeight="900" fill={textColor}
          stroke={textColor === '#fff' ? '#0006' : '#fff6'} strokeWidth="0.6" fontFamily="system-ui, sans-serif" letterSpacing="1">
          {initials.slice(0, 4)}
        </text>
      )}
    </svg>
  );
}
