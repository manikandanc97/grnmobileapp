import React from 'react';
import Svg, { Circle, Path, Rect, G } from 'react-native-svg';
import { Colors } from '@/constants/theme';
import type { IllustrationProps } from './MasonIllustration';

const OUTLINE = Colors.light.text;
const SKIN = '#F2C19E';
const TEAL = Colors.light.brand;
const ACCENT = Colors.light.accent;

export function WelderIllustration({ size = 64 }: IllustrationProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 128 128" fill="none">
      {/* Metal Joint / Beam */}
      <G>
        <Rect x="74" y="96" width="42" height="14" rx="2" fill="#7D9297" stroke={OUTLINE} strokeWidth={2.5} />
        <Rect x="92" y="76" width="12" height="22" rx="2" fill="#9FB3B8" stroke={OUTLINE} strokeWidth={2.5} />
        {/* Welding Spark */}
        <Circle cx="92" cy="94" r="5" fill={ACCENT} />
        <Path d="M84 86 L88 90 M100 86 L96 90 M84 100 L88 97" stroke={ACCENT} strokeWidth={2.5} strokeLinecap="round" />
      </G>

      {/* Torso (Protective Welding Apron) */}
      <Path
        d="M16 112 C16 82, 28 74, 44 74 C60 74, 70 82, 72 112 Z"
        fill={Colors.light.primaryPressed}
        stroke={OUTLINE}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <Rect x="28" y="76" width="32" height="36" rx="4" fill={ACCENT} stroke={OUTLINE} strokeWidth={2.5} />

      {/* Neck & Welding Helmet */}
      <Rect x="37" y="64" width="14" height="12" rx="4" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} />
      <Rect x="24" y="22" width="40" height="44" rx="14" fill={TEAL} stroke={OUTLINE} strokeWidth={3} />
      {/* Dark Visor */}
      <Rect x="30" y="34" width="28" height="14" rx="4" fill={OUTLINE} stroke={Colors.light.surface} strokeWidth={1.8} />

      {/* Arm & Welding Torch */}
      <Path d="M60 86 L78 82 L81 89 L63 94 Z" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} strokeLinejoin="round" />
      <Path d="M78 84 L90 92" stroke={OUTLINE} strokeWidth={4} strokeLinecap="round" />
    </Svg>
  );
}
