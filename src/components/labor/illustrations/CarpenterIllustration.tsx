import React from 'react';
import Svg, { Circle, Path, Rect, G } from 'react-native-svg';
import { Colors } from '@/constants/theme';
import type { IllustrationProps } from './MasonIllustration';

const OUTLINE = Colors.light.text;
const SKIN = '#F2C19E';
const TEAL = Colors.light.brand;
const ACCENT = Colors.light.accent;
const ACCENT_DARK = Colors.light.accentInk;

export function CarpenterIllustration({ size = 64 }: IllustrationProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 128 128" fill="none">
      {/* Wooden Plank on Workbench */}
      <G>
        <Rect x="64" y="88" width="52" height="10" rx="2" fill="#D9A86C" stroke={OUTLINE} strokeWidth={2.5} />
        <Rect x="72" y="98" width="8" height="14" fill={ACCENT_DARK} stroke={OUTLINE} strokeWidth={2.2} />
        <Rect x="102" y="98" width="8" height="14" fill={ACCENT_DARK} stroke={OUTLINE} strokeWidth={2.2} />
      </G>

      {/* Torso */}
      <Path
        d="M14 112 C14 82, 26 74, 42 74 C58 74, 68 82, 70 112 Z"
        fill={ACCENT}
        stroke={OUTLINE}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <Rect x="30" y="75" width="7" height="37" fill={TEAL} stroke={OUTLINE} strokeWidth={2.2} />
      <Rect x="48" y="75" width="7" height="37" fill={TEAL} stroke={OUTLINE} strokeWidth={2.2} />

      {/* Neck & Head */}
      <Rect x="35" y="62" width="14" height="14" rx="5" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} />
      <Circle cx="42" cy="46" r="18" fill={SKIN} stroke={OUTLINE} strokeWidth={3} />
      <Circle cx="37" cy="47" r="2.1" fill={OUTLINE} />
      <Circle cx="48" cy="47" r="2.1" fill={OUTLINE} />
      <Path d="M37 54 Q42 58 47 54" stroke={OUTLINE} strokeWidth={2.3} strokeLinecap="round" />

      {/* Cap */}
      <Path d="M23 38 C23 23, 61 23, 61 38 Z" fill={TEAL} stroke={OUTLINE} strokeWidth={3} />
      <Rect x="20" y="36" width="44" height="5" rx="2.5" fill={ACCENT_DARK} stroke={OUTLINE} strokeWidth={2.2} />

      {/* Arm & Hand Saw */}
      <Path d="M58 84 L74 72 L79 79 L62 91 Z" fill={SKIN} stroke={OUTLINE} strokeWidth={2.5} strokeLinejoin="round" />
      <Path
        d="M72 64 L84 64 L84 76 L72 76 Z"
        fill={ACCENT_DARK}
        stroke={OUTLINE}
        strokeWidth={2.2}
        strokeLinejoin="round"
      />
      <Path
        d="M84 68 L112 88 L104 92 L82 76 Z"
        fill="#B6C6CA"
        stroke={OUTLINE}
        strokeWidth={2.2}
        strokeLinejoin="round"
      />
    </Svg>
  );
}
