import React from 'react';
import Svg, { Circle, Path, Rect, G } from 'react-native-svg';
import { Colors } from '@/constants/theme';
import type { IllustrationProps } from './MasonIllustration';

const OUTLINE = Colors.light.text;
const SKIN = '#F2C19E';
const TEAL = Colors.light.brand;
const ACCENT = Colors.light.accent;
const ACCENT_DARK = Colors.light.accentInk;

export function ElectricianIllustration({ size = 64 }: IllustrationProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 128 128" fill="none">
      {/* Electrical Panel Box */}
      <G>
        <Rect x="78" y="42" width="38" height="56" rx="4" fill={Colors.light.surfaceMuted} stroke={OUTLINE} strokeWidth={2.8} />
        <Rect x="84" y="50" width="26" height="16" rx="2" fill={Colors.light.brandBg} stroke={OUTLINE} strokeWidth={2} />
        {/* Lightning Bolt on Panel */}
        <Path
          d="M99 52 L92 59 L97 59 L94 65 L103 57 L98 57 Z"
          fill={ACCENT}
          stroke={OUTLINE}
          strokeWidth={1.3}
          strokeLinejoin="round"
        />
        {/* Breaker switches */}
        <Rect x="86" y="72" width="8" height="6" rx="1" fill={TEAL} stroke={OUTLINE} strokeWidth={1.8} />
        <Rect x="98" y="72" width="8" height="6" rx="1" fill={ACCENT} stroke={OUTLINE} strokeWidth={1.8} />
        <Rect x="86" y="83" width="8" height="6" rx="1" fill={TEAL} stroke={OUTLINE} strokeWidth={1.8} />
        <Rect x="98" y="83" width="8" height="6" rx="1" fill={TEAL} stroke={OUTLINE} strokeWidth={1.8} />
      </G>

      {/* Torso */}
      <Path
        d="M16 112 C16 82, 28 74, 44 74 C60 74, 70 82, 72 112 Z"
        fill={TEAL}
        stroke={OUTLINE}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <Rect x="22" y="92" width="44" height="7" rx="2" fill={ACCENT} stroke={OUTLINE} strokeWidth={2.2} />

      {/* Neck & Head */}
      <Rect x="37" y="62" width="14" height="14" rx="5" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} />
      <Circle cx="44" cy="46" r="18" fill={SKIN} stroke={OUTLINE} strokeWidth={3} />
      <Circle cx="39" cy="47" r="2.1" fill={OUTLINE} />
      <Circle cx="50" cy="47" r="2.1" fill={OUTLINE} />
      <Path d="M39 54 Q44 58 49 54" stroke={OUTLINE} strokeWidth={2.3} strokeLinecap="round" />

      {/* Helmet */}
      <Path d="M24 39 C24 22, 64 22, 64 39 Z" fill={ACCENT} stroke={OUTLINE} strokeWidth={3} />
      <Rect x="21" y="37" width="46" height="6" rx="3" fill={ACCENT_DARK} stroke={OUTLINE} strokeWidth={2.5} />

      {/* Arm & Insulated Screwdriver */}
      <Path d="M60 86 L78 76 L82 82 L64 93 Z" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} strokeLinejoin="round" />
      <Rect x="72" y="72" width="12" height="6" rx="2" fill="#B8413D" stroke={OUTLINE} strokeWidth={2} />
      <Path d="M84 75 L94 75" stroke="#9FB3B8" strokeWidth={3} strokeLinecap="round" />
    </Svg>
  );
}
