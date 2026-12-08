import React, { createContext, useContext, useState, useCallback, useMemo, useEffect, useRef } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView,
  Animated,
  Easing,
  Platform,
  useWindowDimensions,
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
import { normalizeAppPath } from '@/lib/navigationHistory';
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

  const openDrawer = useCallback(() => setIsOpen(true), []);
  const closeDrawer = useCallback(() => setIsOpen(false), []);

  const drawerValue = useMemo(
    () => ({ isOpen, openDrawer, closeDrawer }),
    [isOpen, openDrawer, closeDrawer],
  );

  return (
    <DrawerContext.Provider value={drawerValue}>
      {children}
      {isOpen && <DrawerModal visible={isOpen} onClose={closeDrawer} />}
    </DrawerContext.Provider>
  );
}

function DrawerModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const drawerWidth = Math.min(Math.round(screenWidth * 0.82), 320);

  const [modalVisible, setModalVisible] = useState(false);
  const [slideAnim] = useState(() => new Animated.Value(-drawerWidth));
  const [backdropAnim] = useState(() => new Animated.Value(0));
  const isClosingRef = useRef(false);
  const useNative = Platform.OS !== 'web';

  useEffect(() => {
    if (visible) {
      isClosingRef.current = false;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setModalVisible(true);
      slideAnim.setValue(-drawerWidth);
      backdropAnim.setValue(0);

      Animated.parallel([
        Animated.timing(slideAnim, {
          toValue: 0,
          duration: 240,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: useNative,
        }),
        Animated.timing(backdropAnim, {
          toValue: 1,
          duration: 220,
          easing: Easing.out(Easing.ease),
          useNativeDriver: useNative,
        }),
      ]).start();
    }
  }, [visible, drawerWidth, slideAnim, backdropAnim, useNative]);

  const animateClose = useCallback(
    (afterClose?: () => void) => {
      if (isClosingRef.current) return;
      isClosingRef.current = true;

      Animated.parallel([
        Animated.timing(slideAnim, {
          toValue: -drawerWidth,
          duration: 200,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: useNative,
        }),
        Animated.timing(backdropAnim, {
          toValue: 0,
          duration: 180,
          easing: Easing.in(Easing.ease),
          useNativeDriver: useNative,
        }),
      ]).start(() => {
        setModalVisible(false);
        isClosingRef.current = false;
        onClose();
        afterClose?.();
      });
    },
    [drawerWidth, slideAnim, backdropAnim, useNative, onClose]
  );

  const handleNavigate = (route: string) => {
    const normalizedCurrent = normalizeAppPath(pathname);
    const normalizedTarget = normalizeAppPath(route);
    if (normalizedCurrent && normalizedCurrent === normalizedTarget) {
      animateClose();
      return;
    }
    animateClose(() => {
      router.navigate(route as never);
    });
  };

  const isRouteActive = (item: MenuItem) => {
    if (item.id === 'dashboard') {
      return pathname === '/' || pathname === '/index' || pathname === '/(app)';
    }
    return item.matchPrefixes.some((prefix) => pathname.startsWith(prefix));
  };

  if (!modalVisible) return null;

  return (
    <Modal
      visible={modalVisible}
      animationType="none"
      transparent
      statusBarTranslucent
      onRequestClose={() => animateClose()}
    >
      <View style={styles.overlay}>
        <Animated.View
          pointerEvents="none"
          style={[styles.backdropOverlay, { opacity: backdropAnim }]}
        />
        <Animated.View
          style={[
            styles.drawer,
            {
              width: drawerWidth,
              paddingTop: Math.max(insets.top, 16),
              paddingBottom: Math.max(insets.bottom, 16),
              transform: [{ translateX: slideAnim }],
            },
          ]}
        >
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.brandRow}>
              <BrandMark size={38} />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close menu"
              onPress={() => animateClose()}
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
        </Animated.View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss navigation menu"
          style={styles.backdrop}
          onPress={() => animateClose()}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    flexDirection: 'row',
  },
  backdropOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.light.backdrop,
  },
  drawer: {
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
    flex: 1,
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
