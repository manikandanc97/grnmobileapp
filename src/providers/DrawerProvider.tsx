import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
} from 'react-native';
import { useRouter, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  LayoutDashboard,
  Building2,
  Users,
  Boxes,
  ReceiptIndianRupee,
  BookOpen,
  BarChart3,
  Search,
  Settings,
  X,
  ChevronRight,
} from 'lucide-react-native';
import { BrandMark } from '@/components/brand/BrandMark';
import { Colors, Spacing, Radius, Typography, Shadows, TouchTargets } from '@/constants/theme';

interface DrawerContextValue {
  isOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
}

const DrawerContext = createContext<DrawerContextValue>({
  isOpen: false,
  openDrawer: () => {},
  closeDrawer: () => {},
});

export function useDrawer() {
  return useContext(DrawerContext);
}

interface MenuItem {
  id: string;
  title: string;
  subtitle: string;
  route: string;
  matchPrefixes: string[];
  Icon: React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>;
}

const MENU_ITEMS: MenuItem[] = [
  {
    id: 'dashboard',
    title: 'Dashboard',
    subtitle: 'Overview',
    route: '/(app)',
    matchPrefixes: ['/', '/(app)'],
    Icon: LayoutDashboard,
  },
  {
    id: 'sites',
    title: 'Site Management',
    subtitle: 'Projects',
    route: '/(app)/sites',
    matchPrefixes: ['/sites'],
    Icon: Building2,
  },
  {
    id: 'labor',
    title: 'Labour Attendance',
    subtitle: 'Daily & Weekly Salary',
    route: '/(app)/labor',
    matchPrefixes: ['/labor'],
    Icon: Users,
  },
  {
    id: 'materials',
    title: 'Materials',
    subtitle: 'Purchase & Stock',
    route: '/(app)/materials',
    matchPrefixes: ['/materials'],
    Icon: Boxes,
  },
  {
    id: 'expenses',
    title: 'Expenses',
    subtitle: 'Daily Expenses',
    route: '/(app)/expenses',
    matchPrefixes: ['/expenses'],
    Icon: ReceiptIndianRupee,
  },
  {
    id: 'accounts',
    title: 'Accounts',
    subtitle: 'Ledger & Cash Book',
    route: '/(app)/cash-book',
    matchPrefixes: ['/cash-book'],
    Icon: BookOpen,
  },
  {
    id: 'reports',
    title: 'Reports',
    subtitle: 'Analytics & Export',
    route: '/(app)/reports',
    matchPrefixes: ['/reports', '/more/reports'],
    Icon: BarChart3,
  },
  {
    id: 'search',
    title: 'Smart Search',
    subtitle: 'Purchases, Stock & Expenses',
    route: '/(app)/search',
    matchPrefixes: ['/search'],
    Icon: Search,
  },
  {
    id: 'settings',
    title: 'Settings',
    subtitle: 'Preferences',
    route: '/(app)/settings',
    matchPrefixes: ['/settings', '/more/settings', '/more'],
    Icon: Settings,
  },
];

export function DrawerProvider({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();

  const openDrawer = useCallback(() => setIsOpen(true), []);
  const closeDrawer = useCallback(() => setIsOpen(false), []);

  const handleNavigate = (route: string) => {
    setIsOpen(false);
    router.push(route as never);
  };

  const isRouteActive = (item: MenuItem) => {
    if (item.id === 'dashboard') {
      return pathname === '/' || pathname === '/index' || pathname === '/(app)';
    }
    return item.matchPrefixes.some((prefix) => pathname.startsWith(prefix));
  };

  const drawerValue = useMemo(
    () => ({ isOpen, openDrawer, closeDrawer }),
    [isOpen, openDrawer, closeDrawer],
  );

  return (
    <DrawerContext.Provider value={drawerValue}>
      {children}
      <Modal
        visible={isOpen}
        animationType="fade"
        transparent
        statusBarTranslucent
        onRequestClose={closeDrawer}
      >
        <View style={styles.overlay}>
          <View
            style={[
              styles.drawer,
              {
                paddingTop: Math.max(insets.top, 16),
                paddingBottom: Math.max(insets.bottom, 16),
              },
            ]}
          >
            {/* Header */}
            <View style={styles.header}>
              <View style={styles.brandRow}>
                <BrandMark size={38} />
                <View style={styles.brandText}>
                  <Text style={styles.brandTitle}>GRN CONSTRUCTION</Text>
                  <Text style={styles.brandSubtitle}>Construction Management</Text>
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close menu"
                onPress={closeDrawer}
                style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
              >
                <X size={20} color={Colors.light.textSecondary} />
              </Pressable>
            </View>

            {/* Menu Items */}
            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
            >
              {MENU_ITEMS.map((item) => {
                const active = isRouteActive(item);
                const Icon = item.Icon;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.title}, ${item.subtitle}`}
                    onPress={() => handleNavigate(item.route)}
                    style={({ pressed }) => [
                      styles.menuItem,
                      active && styles.menuItemActive,
                      pressed && styles.menuItemPressed,
                    ]}
                  >
                    <View style={[styles.iconBox, active && styles.iconBoxActive]}>
                      <Icon
                        size={20}
                        color={active ? Colors.light.onPrimary : Colors.light.brand}
                        strokeWidth={active ? 2.2 : 1.8}
                      />
                    </View>
                    <View style={styles.itemText}>
                      <Text style={[styles.itemTitle, active && styles.itemTitleActive]}>
                        {item.title}
                      </Text>
                      <Text style={styles.itemSubtitle}>{item.subtitle}</Text>
                    </View>
                    <ChevronRight
                      size={16}
                      color={active ? Colors.light.brand : Colors.light.textMuted}
                    />
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss navigation menu"
            style={styles.backdrop}
            onPress={closeDrawer}
          />
        </View>
      </Modal>
    </DrawerContext.Provider>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: Colors.light.backdrop,
  },
  drawer: {
    width: '82%',
    maxWidth: 320,
    backgroundColor: Colors.light.surface,
    height: '100%',
    borderRightWidth: 1,
    borderRightColor: Colors.light.border,
    ...Shadows.lg,
  },
  backdrop: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: Colors.light.border,
    backgroundColor: Colors.light.brandBg,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    flex: 1,
  },
  brandText: {
    flex: 1,
  },
  brandTitle: {
    ...Typography.cardTitle,
    color: Colors.light.brand,
    letterSpacing: 0.3,
  },
  brandSubtitle: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginTop: 1,
  },
  closeBtn: {
    width: TouchTargets.min,
    height: TouchTargets.min,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
  },
  pressed: {
    opacity: 0.7,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.md,
    gap: 6,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm + 4,
    paddingHorizontal: Spacing.sm + 4,
    paddingVertical: Spacing.sm + 4,
    borderRadius: Radius.md,
    minHeight: 54,
  },
  menuItemActive: {
    backgroundColor: Colors.light.brandBg,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
  },
  menuItemPressed: {
    backgroundColor: Colors.light.surfaceMuted,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBoxActive: {
    backgroundColor: Colors.light.brand,
  },
  itemText: {
    flex: 1,
  },
  itemTitle: {
    ...Typography.cardTitle,
    fontSize: 15,
    color: Colors.light.text,
  },
  itemTitleActive: {
    color: Colors.light.brand,
    fontWeight: '700',
  },
  itemSubtitle: {
    ...Typography.caption,
    color: Colors.light.textSecondary,
    marginTop: 1,
  },
});
