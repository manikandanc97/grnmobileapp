import React from 'react';
import Svg, { Circle, Path, Rect, G } from 'react-native-svg';
import { Colors } from '@/constants/theme';
import type { IllustrationProps } from './MasonIllustration';

const OUTLINE = Colors.light.text;
const SKIN = '#F2C19E';
const TEAL = Colors.light.brand;
const ACCENT = Colors.light.accent;
const ACCENT_DARK = Colors.light.accentInk;
const BRICK_A = '#C96A4B';
const BRICK_B = '#B45639';

export function FemaleHelperIllustration({ size = 64 }: IllustrationProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 128 128" fill="none">
      {/* Hair Bun & Back Hair */}
      <Circle cx="31" cy="54" r="9" fill={OUTLINE} />
      <Circle cx="50" cy="48" r="22" fill={OUTLINE} />

      {/* Torso (Blouse & Saree Drape) */}
      <Path
        d="M22 112 C22 82, 34 74, 50 74 C66 74, 78 82, 78 112 Z"
        fill={Colors.light.success}
        stroke={OUTLINE}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <Path
        d="M32 76 L66 112 L34 112 L24 88 Z"
        fill={ACCENT}
        stroke={OUTLINE}
        strokeWidth={2.5}
        strokeLinejoin="round"
      />

      {/* Neck & Head */}
      <Rect x="43" y="62" width="14" height="14" rx="5" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} />
      <Circle cx="50" cy="46" r="18.5" fill={SKIN} stroke={OUTLINE} strokeWidth={3} />
      <Circle cx="44.5" cy="47" r="2.1" fill={OUTLINE} />
      <Circle cx="55.5" cy="47" r="2.1" fill={OUTLINE} />
      <Circle cx="50" cy="42" r="1.5" fill="#B8413D" />
      <Path d="M44.5 55 Q50 58.5 55.5 55" stroke={OUTLINE} strokeWidth={2.3} strokeLinecap="round" />

      {/* Safety Helmet */}
      <Path d="M30 39 C30 22, 70 22, 70 39 Z" fill={ACCENT} stroke={OUTLINE} strokeWidth={3} strokeLinejoin="round" />
      <Rect x="26" y="37" width="48" height="6" rx="3" fill={ACCENT_DARK} stroke={OUTLINE} strokeWidth={2.5} />

      {/* Arm holding basket */}
      <Path d="M68 88 L88 92 L88 100 L66 96 Z" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} strokeLinejoin="round" />

      {/* Material Basket with Bricks */}
      <G>
        <Path d="M70 86 L114 86 L108 102 L76 102 Z" fill={TEAL} stroke={OUTLINE} strokeWidth={2.5} strokeLinejoin="round" />
        <Rect x="75" y="75" width="17" height="11" rx="2" fill={BRICK_A} stroke={OUTLINE} strokeWidth={2.3} />
        <Rect x="92" y="75" width="17" height="11" rx="2" fill={BRICK_B} stroke={OUTLINE} strokeWidth={2.3} />
        <Rect x="83" y="64" width="17" height="11" rx="2" fill={BRICK_B} stroke={OUTLINE} strokeWidth={2.3} />
      </G>
    </Svg>
  );
}
