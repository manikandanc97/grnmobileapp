import React from 'react';
import Svg, { Circle, Path, Rect, G } from 'react-native-svg';
import { Colors } from '@/constants/theme';
import type { IllustrationProps } from './MasonIllustration';

const OUTLINE = Colors.light.text;
const SKIN = '#F2C19E';
const TEAL = Colors.light.brand;
const ACCENT = Colors.light.accent;
const ACCENT_DARK = Colors.light.accentInk;

export function BarBenderIllustration({ size = 64 }: IllustrationProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 128 128" fill="none">
      {/* Steel Reinforcement Bars (Rebar Grid) */}
      <G>
        <Path d="M74 108 L116 64" stroke="#607376" strokeWidth={5} strokeLinecap="round" />
        <Path d="M86 112 L118 78" stroke="#607376" strokeWidth={5} strokeLinecap="round" />
        <Path d="M70 84 L116 84" stroke={OUTLINE} strokeWidth={4.5} strokeLinecap="round" />
        <Path d="M74 98 L116 98" stroke={OUTLINE} strokeWidth={4.5} strokeLinecap="round" />
        {/* Tie Wire Knot */}
        <Circle cx="94" cy="84" r="4" fill={ACCENT} stroke={OUTLINE} strokeWidth={2} />
      </G>

      {/* Torso */}
      <Path
        d="M16 112 C16 82, 28 74, 44 74 C60 74, 70 82, 72 112 Z"
        fill={TEAL}
        stroke={OUTLINE}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <Rect x="22" y="92" width="44" height="6" rx="2" fill={ACCENT} stroke={OUTLINE} strokeWidth={2} />

      {/* Neck & Head */}
      <Rect x="37" y="62" width="14" height="14" rx="5" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} />
      <Circle cx="44" cy="46" r="18" fill={SKIN} stroke={OUTLINE} strokeWidth={3} />
      <Circle cx="39" cy="47" r="2.1" fill={OUTLINE} />
      <Circle cx="50" cy="47" r="2.1" fill={OUTLINE} />
      <Path d="M39 54 Q44 58 49 54" stroke={OUTLINE} strokeWidth={2.3} strokeLinecap="round" />

      {/* Helmet */}
      <Path d="M24 39 C24 22, 64 22, 64 39 Z" fill={ACCENT} stroke={OUTLINE} strokeWidth={3} />
      <Rect x="21" y="37" width="46" height="6" rx="3" fill={ACCENT_DARK} stroke={OUTLINE} strokeWidth={2.5} />

      {/* Arm & Rebar Bender/Plier */}
      <Path d="M60 84 L82 78 L85 85 L63 92 Z" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} strokeLinejoin="round" />
      <Path d="M82 74 L96 82 L84 88" stroke={TEAL} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}
