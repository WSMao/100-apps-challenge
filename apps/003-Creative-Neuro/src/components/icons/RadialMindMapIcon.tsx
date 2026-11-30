import React from 'react';

export interface RadialMindMapIconProps {
  className?: string;
}

/**
 * Radial-style MindMap icon: one central node branching to 2 child nodes on the left
 * and 2 child nodes on the right, styled to match Lucide 24x24 stroke icons.
 */
export const RadialMindMapIcon: React.FC<RadialMindMapIconProps> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    {/* Center node */}
    <rect x="9.5" y="9.5" width="5" height="5" rx="1.5" />
    {/* Left 2 child nodes */}
    <rect x="2" y="4.5" width="4" height="4" rx="1" />
    <rect x="2" y="15.5" width="4" height="4" rx="1" />
    {/* Right 2 child nodes */}
    <rect x="18" y="4.5" width="4" height="4" rx="1" />
    <rect x="18" y="15.5" width="4" height="4" rx="1" />
    {/* Radial branches */}
    <path d="M9.5 12C7.5 12 8 6.5 6 6.5" />
    <path d="M9.5 12C7.5 12 8 17.5 6 17.5" />
    <path d="M14.5 12C16.5 12 16 6.5 18 6.5" />
    <path d="M14.5 12C16.5 12 16 17.5 18 17.5" />
  </svg>
);
