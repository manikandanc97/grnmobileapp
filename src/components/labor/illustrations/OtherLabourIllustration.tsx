import React from 'react';
import Svg, { Circle, Path, Rect, G } from 'react-native-svg';
import { Colors } from '@/constants/theme';
import type { IllustrationProps } from './MasonIllustration';

const OUTLINE = Colors.light.text;
const SKIN = '#F2C19E';
const TEAL = Colors.light.brand;
const ACCENT = Colors.light.accent;
const ACCENT_DARK = Colors.light.accentInk;

export function OtherLabourIllustration({ size = 64 }: IllustrationProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 128 128" fill="none">
      {/* Torso */}
      <Path
        d="M20 112 C20 82, 32 74, 48 74 C64 74, 76 82, 76 112 Z"
        fill={TEAL}
        stroke={OUTLINE}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <Rect x="24" y="92" width="48" height="6" rx="2" fill={ACCENT} stroke={OUTLINE} strokeWidth={2.2} />

      {/* Neck & Head */}
      <Rect x="41" y="62" width="14" height="14" rx="5" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} />
      <Circle cx="48" cy="46" r="18" fill={SKIN} stroke={OUTLINE} strokeWidth={3} />
      <Circle cx="43" cy="47" r="2.1" fill={OUTLINE} />
      <Circle cx="54" cy="47" r="2.1" fill={OUTLINE} />
      <Path d="M43 54 Q48 58 53 54" stroke={OUTLINE} strokeWidth={2.3} strokeLinecap="round" />

      {/* Helmet */}
      <Path d="M28 39 C28 22, 68 22, 68 39 Z" fill={ACCENT} stroke={OUTLINE} strokeWidth={3} />
      <Rect x="25" y="37" width="46" height="6" rx="3" fill={ACCENT_DARK} stroke={OUTLINE} strokeWidth={2.5} />

      {/* Shovel */}
      <G>
        <Path d="M94 34 L94 92" stroke={ACCENT_DARK} strokeWidth={4.5} strokeLinecap="round" />
        <Rect x="88" y="30" width="12" height="6" rx="2" fill={TEAL} stroke={OUTLINE} strokeWidth={2} />
        <Path
          d="M84 90 L104 90 L102 110 C102 112, 86 112, 86 110 Z"
          fill="#9FB3B8"
          stroke={OUTLINE}
          strokeWidth={2.5}
          strokeLinejoin="round"
        />
      </G>

      {/* Arm holding shovel */}
      <Path d="M68 82 L94 74 L96 81 L70 90 Z" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} strokeLinejoin="round" />
    </Svg>
  );
}
