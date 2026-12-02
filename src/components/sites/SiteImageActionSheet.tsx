import React from 'react';
import { Modal, View, Text, StyleSheet, Pressable } from 'react-native';
import { Camera, Image as ImageIcon, Trash2, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Colors, Spacing, Radius, Typography, TouchTargets } from '@/constants/theme';

interface SiteImageActionSheetProps {
  visible: boolean;
  hasImage: boolean;
  onTakePhoto: () => void;
  onChooseGallery: () => void;
  onRemovePhoto?: () => void;
  onClose: () => void;
}

export function SiteImageActionSheet({
  visible,
  hasImage,
  onTakePhoto,
  onChooseGallery,
  onRemovePhoto,
  onClose,
}: SiteImageActionSheetProps) {
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={styles.dismiss} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.header}>
            <Text style={styles.title}>Site Cover Photo</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close photo options"
              onPress={onClose}
              style={styles.closeBtn}
            >
              <X size={20} color={Colors.light.textSecondary} />
            </Pressable>
          </View>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onClose();
              onTakePhoto();
            }}
            style={({ pressed }) => [styles.option, pressed && styles.pressed]}
          >
            <View style={[styles.iconBox, { backgroundColor: Colors.light.brandBg }]}>
              <Camera size={18} color={Colors.light.brand} />
            </View>
            <Text style={styles.optionText}>Take Photo</Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onClose();
              onChooseGallery();
            }}
            style={({ pressed }) => [styles.option, pressed && styles.pressed]}
          >
            <View style={[styles.iconBox, { backgroundColor: Colors.light.successBg }]}>
              <ImageIcon size={18} color={Colors.light.success} />
            </View>
            <Text style={styles.optionText}>Choose from Gallery</Text>
          </Pressable>

          {hasImage && onRemovePhoto && (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                onClose();
                onRemovePhoto();
              }}
              style={({ pressed }) => [styles.option, pressed && styles.pressed]}
            >
              <View style={[styles.iconBox, { backgroundColor: Colors.light.errorBg }]}>
                <Trash2 size={18} color={Colors.light.error} />
              </View>
              <Text style={[styles.optionText, { color: Colors.light.error }]}>Remove Photo</Text>
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: Colors.light.backdrop,
    justifyContent: 'flex-end',
  },
  dismiss: {
    flex: 1,
  },
  sheet: {
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    gap: 6,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    marginBottom: 4,
  },
  title: {
    ...Typography.sectionTitle,
    color: Colors.light.text,
  },
  closeBtn: {
    width: TouchTargets.min,
    height: TouchTargets.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: Radius.md,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionText: {
    ...Typography.cardTitle,
    fontSize: 15,
    color: Colors.light.text,
  },
  pressed: {
    backgroundColor: Colors.light.surfaceMuted,
  },
});
