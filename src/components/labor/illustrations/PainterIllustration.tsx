import React from 'react';
import Svg, { Circle, Path, Rect, G } from 'react-native-svg';
import { Colors } from '@/constants/theme';
import type { IllustrationProps } from './MasonIllustration';

const OUTLINE = Colors.light.text;
const SKIN = '#F2C19E';
const TEAL = Colors.light.brand;
const ACCENT = Colors.light.accent;

export function PainterIllustration({ size = 64 }: IllustrationProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 128 128" fill="none">
      {/* Wall Section being painted */}
      <Rect x="82" y="20" width="32" height="92" rx="4" fill="#EDF1EE" stroke={OUTLINE} strokeWidth={2.5} />
      <Rect x="86" y="24" width="24" height="44" rx="2" fill={Colors.light.brandBg} />

      {/* Torso */}
      <Path
        d="M16 112 C16 82, 28 74, 44 74 C60 74, 70 82, 72 112 Z"
        fill={Colors.light.surface}
        stroke={OUTLINE}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <Rect x="32" y="75" width="7" height="37" fill={TEAL} stroke={OUTLINE} strokeWidth={2.2} />
      <Rect x="50" y="75" width="7" height="37" fill={TEAL} stroke={OUTLINE} strokeWidth={2.2} />

      {/* Neck & Head */}
      <Rect x="37" y="62" width="14" height="14" rx="5" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} />
      <Circle cx="44" cy="46" r="18" fill={SKIN} stroke={OUTLINE} strokeWidth={3} />
      <Circle cx="39" cy="47" r="2.1" fill={OUTLINE} />
      <Circle cx="50" cy="47" r="2.1" fill={OUTLINE} />
      <Path d="M39 54 Q44 58 49 54" stroke={OUTLINE} strokeWidth={2.3} strokeLinecap="round" />

      {/* Painter Cap */}
      <Path d="M25 38 C25 23, 63 23, 63 38 Z" fill={TEAL} stroke={OUTLINE} strokeWidth={3} />
      <Path d="M54 37 L72 39 L70 43 L52 41 Z" fill={ACCENT} stroke={OUTLINE} strokeWidth={2.2} strokeLinejoin="round" />

      {/* Arm & Paint Roller */}
      <Path d="M62 84 L80 68 L85 74 L68 92 Z" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} strokeLinejoin="round" />
      <Path d="M84 68 L94 56 L94 48" stroke={OUTLINE} strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round" />
      <Rect x="82" y="34" width="24" height="12" rx="4" fill={ACCENT} stroke={OUTLINE} strokeWidth={2.5} />

      {/* Paint Bucket */}
      <G>
        <Path d="M66 94 L88 94 L85 112 L69 112 Z" fill={TEAL} stroke={OUTLINE} strokeWidth={2.5} strokeLinejoin="round" />
        <Rect x="64" y="90" width="26" height="5" rx="2" fill={ACCENT} stroke={OUTLINE} strokeWidth={2.2} />
      </G>
    </Svg>
  );
}
