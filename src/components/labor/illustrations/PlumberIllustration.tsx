import React from 'react';
import Svg, { Circle, Path, Rect, G } from 'react-native-svg';
import { Colors } from '@/constants/theme';
import type { IllustrationProps } from './MasonIllustration';

const OUTLINE = Colors.light.text;
const SKIN = '#F2C19E';
const TEAL = Colors.light.brand;
const ACCENT = Colors.light.accent;
const ACCENT_DARK = Colors.light.accentInk;

export function PlumberIllustration({ size = 64 }: IllustrationProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 128 128" fill="none">
      {/* Water Pipe Assembly */}
      <G>
        <Path
          d="M84 112 L84 74 C84 64, 90 60, 100 60 L114 60"
          stroke="#6F9CA6"
          strokeWidth={12}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <Path
          d="M84 112 L84 74 C84 64, 90 60, 100 60 L114 60"
          stroke={OUTLINE}
          strokeWidth={14}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.18}
        />
        <Rect x="76" y="84" width="16" height="8" rx="2" fill={TEAL} stroke={OUTLINE} strokeWidth={2.2} />
        <Rect x="98" y="52" width="8" height="16" rx="2" fill={TEAL} stroke={OUTLINE} strokeWidth={2.2} />
      </G>

      {/* Torso */}
      <Path
        d="M16 112 C16 82, 28 74, 44 74 C60 74, 70 82, 72 112 Z"
        fill={TEAL}
        stroke={OUTLINE}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <Rect x="32" y="75" width="7" height="37" fill={Colors.light.brandSecondary} stroke={OUTLINE} strokeWidth={2.2} />
      <Rect x="50" y="75" width="7" height="37" fill={Colors.light.brandSecondary} stroke={OUTLINE} strokeWidth={2.2} />

      {/* Neck & Head */}
      <Rect x="37" y="62" width="14" height="14" rx="5" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} />
      <Circle cx="44" cy="46" r="18" fill={SKIN} stroke={OUTLINE} strokeWidth={3} />
      <Circle cx="39" cy="47" r="2.1" fill={OUTLINE} />
      <Circle cx="50" cy="47" r="2.1" fill={OUTLINE} />
      <Path d="M39 54 Q44 58 49 54" stroke={OUTLINE} strokeWidth={2.3} strokeLinecap="round" />

      {/* Helmet */}
      <Path d="M24 39 C24 22, 64 22, 64 39 Z" fill={ACCENT} stroke={OUTLINE} strokeWidth={3} />
      <Rect x="21" y="37" width="46" height="6" rx="3" fill={ACCENT_DARK} stroke={OUTLINE} strokeWidth={2.5} />

      {/* Arm & Pipe Wrench */}
      <Path d="M60 88 L76 80 L80 87 L63 96 Z" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} strokeLinejoin="round" />
      <Path
        d="M72 82 L94 68 L99 74 L77 88 Z"
        fill="#B8413D"
        stroke={OUTLINE}
        strokeWidth={2.2}
        strokeLinejoin="round"
      />
      <Path
        d="M92 64 C98 58, 106 64, 102 72 L95 76 Z"
        fill="#9FB3B8"
        stroke={OUTLINE}
        strokeWidth={2.2}
        strokeLinejoin="round"
      />
    </Svg>
  );
}
