import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Modal,
  FlatList,
} from 'react-native';
import { Building2, ChevronDown, Check, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SiteItem } from '@/types/dashboard';
import { Colors, Spacing, Radius, Typography, Shadows, TouchTargets } from '@/constants/theme';

interface SiteSelectorBarProps {
  sites: SiteItem[];
  selectedSiteId: string;
  onSelectSite: (siteId: string) => void;
  allowAll?: boolean;
  allLabel?: string;
}

export function SiteSelectorBar({
  sites,
  selectedSiteId,
  onSelectSite,
  allowAll = false,
  allLabel = 'All Sites',
}: SiteSelectorBarProps) {
  const [modalVisible, setModalVisible] = useState(false);
  const insets = useSafeAreaInsets();

  const selectedSite = sites.find((s) => s.id === selectedSiteId);
  const displayLabel = selectedSiteId === 'all' && allowAll
    ? allLabel
    : selectedSite?.name || (sites.length > 0 ? 'Select Site' : 'No Sites');

  const options: { id: string; name: string; location?: string }[] = [
    ...(allowAll ? [{ id: 'all', name: allLabel, location: 'Combined across all sites' }] : []),
    ...sites.map((s) => ({ id: s.id, name: s.name, location: s.location })),
  ];

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Selected site: ${displayLabel}`}
        onPress={() => setModalVisible(true)}
        style={({ pressed }) => [styles.selectorBtn, pressed && styles.pressed]}
      >
        <View style={styles.left}>
          <View style={styles.iconWrap}>
            <Building2 size={16} color={Colors.light.brand} />
          </View>
          <View style={styles.textWrap}>
            <Text style={styles.label} numberOfLines={1}>
              {displayLabel}
            </Text>
            {selectedSite?.location ? (
              <Text style={styles.sub} numberOfLines={1}>
                {selectedSite.location}
              </Text>
            ) : null}
          </View>
        </View>
        <ChevronDown size={18} color={Colors.light.brand} />
      </Pressable>

      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setModalVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={styles.modalDismiss} onPress={() => setModalVisible(false)} />
          <View style={[styles.modalSheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Select Site</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close site selector"
                onPress={() => setModalVisible(false)}
                style={styles.closeBtn}
              >
                <X size={20} color={Colors.light.textSecondary} />
              </Pressable>
            </View>
            <FlatList
              data={options}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => {
                const active = item.id === selectedSiteId;
                return (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      onSelectSite(item.id);
                      setModalVisible(false);
                    }}
                    style={({ pressed }) => [
                      styles.optionRow,
                      active && styles.optionRowActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.optionText}>
                      <Text style={[styles.optionName, active && styles.optionNameActive]}>
                        {item.name}
                      </Text>
                      {item.location ? (
                        <Text style={styles.optionSub}>{item.location}</Text>
                      ) : null}
                    </View>
                    {active && <Check size={18} color={Colors.light.brand} />}
                  </Pressable>
                );
              }}
              ListEmptyComponent={
                <Text style={styles.emptyText}>No sites available. Create a site first.</Text>
              }
            />
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  selectorBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.sm + 4,
    paddingVertical: Spacing.sm,
    minHeight: TouchTargets.min,
    ...Shadows.sm,
  },
  left: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.brandBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: {
    flex: 1,
    minWidth: 0,
  },
  label: {
    ...Typography.cardTitle,
    fontSize: 14,
    color: Colors.light.text,
  },
  sub: {
    ...Typography.caption,
    fontSize: 11,
    color: Colors.light.textSecondary,
  },
  pressed: {
    opacity: 0.75,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.backdrop,
    justifyContent: 'flex-end',
  },
  modalDismiss: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    maxHeight: '65%',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    marginBottom: Spacing.sm,
  },
  modalTitle: {
    ...Typography.sectionTitle,
    color: Colors.light.text,
  },
  closeBtn: {
    width: TouchTargets.min,
    height: TouchTargets.min,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: Radius.md,
    marginBottom: 4,
  },
  optionRowActive: {
    backgroundColor: Colors.light.brandBg,
  },
  optionText: {
    flex: 1,
  },
  optionName: {
    ...Typography.cardTitle,
    fontSize: 15,
    color: Colors.light.text,
  },
  optionNameActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
  optionSub: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  emptyText: {
    ...Typography.body,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    paddingVertical: Spacing.xl,
  },
});
