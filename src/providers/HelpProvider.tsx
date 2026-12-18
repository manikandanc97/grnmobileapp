import React, {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
} from 'react';
import { usePathname } from 'expo-router';

interface HelpContextValue {
  activeTooltipId: string | null;
  openTooltip: (instanceId: string) => void;
  closeTooltip: (instanceId?: string) => void;
  dismissAllTooltips: () => void;
}

interface ActiveTooltipState {
  id: string;
  pathname: string;
}

const HelpContext = createContext<HelpContextValue | null>(null);

export function HelpProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [activeTooltip, setActiveTooltip] = useState<ActiveTooltipState | null>(null);

  const activeTooltipId =
    activeTooltip && activeTooltip.pathname === pathname ? activeTooltip.id : null;

  const openTooltip = useCallback(
    (instanceId: string) => {
      setActiveTooltip((prev) =>
        prev && prev.id === instanceId && prev.pathname === pathname
          ? null
          : { id: instanceId, pathname },
      );
    },
    [pathname],
  );

  const closeTooltip = useCallback((instanceId?: string) => {
    setActiveTooltip((prev) => {
      if (!prev) return null;
      if (!instanceId || prev.id === instanceId) return null;
      return prev;
    });
  }, []);

  const dismissAllTooltips = useCallback(() => {
    setActiveTooltip(null);
  }, []);

  const value = useMemo<HelpContextValue>(
    () => ({
      activeTooltipId,
      openTooltip,
      closeTooltip,
      dismissAllTooltips,
    }),
    [activeTooltipId, openTooltip, closeTooltip, dismissAllTooltips],
  );

  return <HelpContext.Provider value={value}>{children}</HelpContext.Provider>;
}

export function useHelpContext(): HelpContextValue {
  const ctx = useContext(HelpContext);
  if (!ctx) {
    return {
      activeTooltipId: null,
      openTooltip: () => {},
      closeTooltip: () => {},
      dismissAllTooltips: () => {},
    };
  }
  return ctx;
}
