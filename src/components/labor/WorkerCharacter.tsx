import React from 'react';
import { View, StyleSheet } from 'react-native';
import Svg, { Circle, Path, Rect, G } from 'react-native-svg';
import { Colors, Radius } from '@/constants/theme';

interface WorkerCharacterProps {
  roleKey: string;
  size?: number;
}

export function WorkerCharacter({ roleKey, size = 56 }: WorkerCharacterProps) {
  const isFemale = roleKey === 'women_helper';
  const isMason = roleKey === 'mason';
  const isHelper = roleKey === 'men_helper' || roleKey === 'women_helper';
  const isPainter = roleKey === 'painter';

  const bgTint =
    roleKey === 'mason'
      ? Colors.light.brandBg
      : roleKey === 'men_helper'
      ? Colors.light.successBg
      : roleKey === 'women_helper'
      ? Colors.light.accentBg
      : Colors.light.surfaceMuted;

  const shirtColor = isFemale ? Colors.light.success : Colors.light.brand;
  const strapOrSareeColor = isFemale ? Colors.light.accent : Colors.light.accent;
  const helmetColor = Colors.light.accent;
  const helmetShade = Colors.light.accentInk;
  const skinColor = '#F3C6A5';
  const outline = Colors.light.text;

  return (
    <View style={[styles.wrap, { width: size, height: size, backgroundColor: bgTint }]}>
      <Svg width={size * 0.88} height={size * 0.88} viewBox="0 0 64 64">
        {/* Shoulders / Torso */}
        <Path
          d="M14 56 C14 42, 22 38, 32 38 C42 38, 50 42, 50 56 Z"
          fill={shirtColor}
          stroke={outline}
          strokeWidth={1.6}
        />

        {/* Overalls / Saree drape */}
        {isFemale ? (
          <Path
            d="M22 39 L40 56 L26 56 L18 44 Z"
            fill={strapOrSareeColor}
            stroke={outline}
            strokeWidth={1.2}
          />
        ) : (
          <G>
            <Rect x="22" y="39" width="4" height="17" fill={strapOrSareeColor} stroke={outline} strokeWidth={1.1} />
            <Rect x="38" y="39" width="4" height="17" fill={strapOrSareeColor} stroke={outline} strokeWidth={1.1} />
          </G>
        )}

        {/* Neck */}
        <Rect x="28" y="33" width="8" height="7" rx="3" fill={skinColor} />

        {/* Hair (for female helper) */}
        {isFemale && (
          <Circle cx="32" cy="24" r="11.5" fill={outline} />
        )}

        {/* Head */}
        <Circle
          cx="32"
          cy="24"
          r="9.5"
          fill={skinColor}
          stroke={outline}
          strokeWidth={1.5}
        />

        {/* Eyes & Smile */}
        <Circle cx="28.8" cy="24.2" r="1.1" fill={outline} />
        <Circle cx="35.2" cy="24.2" r="1.1" fill={outline} />
        <Path
          d="M29 28 Q32 30.5 35 28"
          fill="none"
          stroke={outline}
          strokeWidth={1.3}
          strokeLinecap="round"
        />

        {/* Safety Helmet */}
        <Path
          d="M21 20 C21 12.5, 43 12.5, 43 20 Z"
          fill={helmetColor}
          stroke={outline}
          strokeWidth={1.5}
        />
        <Rect
          x="19"
          y="19"
          width="26"
          height="3"
          rx="1.5"
          fill={helmetShade}
          stroke={outline}
          strokeWidth={1.2}
        />

        {/* Role-specific props */}
        {isMason && (
          <G>
            {/* Brick stack */}
            <Rect x="34" y="45" width="12" height="5" rx="1" fill="#C96A4B" stroke={outline} strokeWidth={1.1} />
            <Rect x="46" y="45" width="12" height="5" rx="1" fill="#B85A3D" stroke={outline} strokeWidth={1.1} />
            <Rect x="40" y="40" width="12" height="5" rx="1" fill="#D47858" stroke={outline} strokeWidth={1.1} />
            <Rect x="34" y="50" width="12" height="5" rx="1" fill="#B85A3D" stroke={outline} strokeWidth={1.1} />
            <Rect x="46" y="50" width="12" height="5" rx="1" fill="#C96A4B" stroke={outline} strokeWidth={1.1} />
          </G>
        )}

        {isHelper && (
          <G>
            {/* Brick tray */}
            <Rect x="37" y="47" width="21" height="2.6" rx="1" fill={outline} />
            <Rect x="39" y="42" width="8" height="5" rx="0.8" fill="#C96A4B" stroke={outline} strokeWidth={1} />
            <Rect x="47" y="42" width="8" height="5" rx="0.8" fill="#B85A3D" stroke={outline} strokeWidth={1} />
            <Rect x="43" y="37" width="8" height="5" rx="0.8" fill="#D47858" stroke={outline} strokeWidth={1} />
          </G>
        )}

        {isPainter && (
          <G>
            {/* Paint roller */}
            <Rect x="46" y="36" width="10" height="5" rx="1.5" fill={Colors.light.surface} stroke={outline} strokeWidth={1.2} />
            <Path d="M51 41 L51 54" stroke={outline} strokeWidth={2} strokeLinecap="round" />
          </G>
        )}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
