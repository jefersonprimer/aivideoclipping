import React from 'react';
import type { MotionIconId } from '../../types/studio';

interface AnimatedMotionIconProps {
  iconId: MotionIconId;
  color: string;
  size?: number;
}

export const AnimatedMotionIcon: React.FC<AnimatedMotionIconProps> = ({
  iconId,
  color,
  size = 24,
}) => {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: color,
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };

  switch (iconId) {
    case 'money':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M14.8 9.2c-.5-1-1.5-1.5-2.8-1.5-1.7 0-2.8.8-2.8 2s1 1.7 2.8 2.1c1.8.4 2.9 1 2.9 2.3 0 1.3-1.2 2.2-3 2.2-1.4 0-2.5-.6-3-1.6" />
          <path d="M12 6v12" />
        </svg>
      );
    case 'tech':
      return (
        <svg {...common}>
          <rect x="6" y="6" width="12" height="12" rx="2" />
          <rect x="9.5" y="9.5" width="5" height="5" />
          <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
        </svg>
      );
    case 'ai':
      return (
        <svg {...common}>
          <path d="M12 2l2.4 5.6L20 10l-5.6 2.4L12 18l-2.4-5.6L4 10l5.6-2.4L12 2z" />
          <path d="M19 16l1 2.5L22.5 19 20 20l-1 2.5L18 20l-2.5-1L18 18z" />
        </svg>
      );
    case 'speed':
      return (
        <svg {...common}>
          <path d="M4.5 16.5a9 9 0 1 1 15 0" />
          <path d="M12 14l4-5" />
          <circle cx="12" cy="14" r="1.5" />
        </svg>
      );
    case 'location':
      return (
        <svg {...common}>
          <path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z" />
          <circle cx="12" cy="11" r="2.2" />
        </svg>
      );
    case 'time':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case 'health':
      return (
        <svg {...common}>
          <rect x="4" y="4" width="16" height="16" rx="4" />
          <path d="M12 8v8M8 12h8" />
        </svg>
      );
    case 'education':
      return (
        <svg {...common}>
          <path d="M2 10l10-5 10 5-10 5-10-5z" />
          <path d="M6 12v5c3 2.5 9 2.5 12 0v-5" />
        </svg>
      );
    case 'security':
      return (
        <svg {...common}>
          <path d="M12 3l7 3v5c0 4.8-3 8.5-7 10-4-1.5-7-5.2-7-10V6l7-3z" />
          <path d="M9.5 12l2 2 3.5-4" />
        </svg>
      );
    case 'internet':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3 12h18M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18" />
        </svg>
      );
    case 'energy':
      return (
        <svg {...common}>
          <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" />
        </svg>
      );
    case 'transport':
      return (
        <svg {...common}>
          <path d="M5 13l2-5h10l2 5v5H5v-5z" />
          <circle cx="8" cy="18" r="1.5" />
          <circle cx="16" cy="18" r="1.5" />
        </svg>
      );
    case 'growth':
      return (
        <svg {...common}>
          <path d="M3 17l6-6 4 4 8-8" />
          <path d="M15 7h6v6" />
        </svg>
      );
    case 'decline':
      return (
        <svg {...common}>
          <path d="M3 7l6 6 4-4 8 8" />
          <path d="M15 17h6v-6" />
        </svg>
      );
    case 'question':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.5 9.2a2.6 2.6 0 0 1 5 1c0 1.8-2.5 2.1-2.5 3.8" />
          <circle cx="12" cy="17" r="0.6" fill={color} />
        </svg>
      );
    case 'alert':
      return (
        <svg {...common}>
          <path d="M12 3L2.5 19.5h19L12 3z" />
          <path d="M12 9.5v4.5" />
          <circle cx="12" cy="16.8" r="0.6" fill={color} />
        </svg>
      );
    case 'trophy':
      return (
        <svg {...common}>
          <path d="M7 4h10v5a5 5 0 0 1-10 0V4z" />
          <path d="M12 14v5M8 19h8M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3" />
        </svg>
      );
    case 'star':
      return (
        <svg {...common}>
          <path d="M12 3l2.8 5.8 6.4.9-4.6 4.5 1.1 6.3-5.7-3-5.7 3 1.1-6.3L2.8 9.7l6.4-.9L12 3z" />
        </svg>
      );
    case 'check':
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M8.5 12.2l2.3 2.3 4.7-5" />
        </svg>
      );
  }
};
