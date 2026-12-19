import React, { ComponentRef, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { AppIcon } from '@/components/ui/AppIcon';
import { AppTooltip, type AnchorRect } from '@/components/help/AppTooltip';
import { HelpSheetModal } from '@/components/help/HelpSheetModal';
import { getHelpEntry } from '@/lib/helpContent';
import { useHelpContext } from '@/providers/HelpProvider';
import { IconSizes } from '@/constants/theme';
import type { HelpCalculationData, HelpId } from '@/types/help';
import { cn } from '@/lib/utils';

export interface HelpInfoButtonProps {
  helpId: HelpId;
  calculation?: HelpCalculationData | null;
  accessibilityLabel?: string;
  size?: number;
  className?: string;
  tone?: 'brand' | 'secondary' | 'muted';
}

export function HelpInfoButton({
  helpId,
  calculation,
  accessibilityLabel,
  size = IconSizes.sm,
  className,
  tone = 'brand',
}: HelpInfoButtonProps) {
  const reactId = useId();
  const instanceId = `${helpId}:${reactId}`;
  const { activeTooltipId, openTooltip, closeTooltip } = useHelpContext();
  const isTooltipOpen = activeTooltipId === instanceId;

  const anchorRef = useRef<ComponentRef<typeof View>>(null);
  const [anchorRect, setAnchorRect] = useState<AnchorRect | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  const entry = getHelpEntry(helpId);
  const hasFullSheet =
    entry.details.length > 0 ||
    Boolean(entry.workflowSteps?.length) ||
    Boolean(entry.impactNotes?.length) ||
    Boolean(entry.statuses?.length);

  // Dismiss tooltip if this component unmounts while active
  useEffect(() => {
    return () => {
      closeTooltip(instanceId);
    };
  }, [closeTooltip, instanceId]);

  const measureAndToggle = useCallback(() => {
    if (isTooltipOpen) {
      closeTooltip(instanceId);
      return;
    }

    const node = anchorRef.current;
    if (!node || typeof node.measureInWindow !== 'function') {
      return;
    }

    node.measureInWindow((x, y, width, height) => {
      if (!Number.isFinite(x) || !Number.isFinite(y) || width <= 0 || height <= 0) {
        closeTooltip(instanceId);
        return;
      }
      setAnchorRect({ x, y, width, height });
      openTooltip(instanceId);
    });
  }, [isTooltipOpen, closeTooltip, instanceId, openTooltip]);

  const handleCloseTooltip = useCallback(() => {
    closeTooltip(instanceId);
  }, [closeTooltip, instanceId]);

  const handleOpenFullSheet = useCallback(() => {
    closeTooltip(instanceId);
    setSheetOpen(true);
  }, [closeTooltip, instanceId]);

  return (
    <>
      <View ref={anchorRef} collapsable={false} className={cn('shrink-0 w-touch-compact h-touch-compact items-center justify-center', className)}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={accessibilityLabel ?? `Help for ${entry.title}`}
          accessibilityHint="Opens contextual help tooltip"
          accessibilityState={{ expanded: isTooltipOpen }}
          hitSlop={12}
          onPress={measureAndToggle}
          onHoverIn={
            Platform.OS === 'web'
              ? () => {
                  if (!isTooltipOpen && !sheetOpen) {
                    measureAndToggle();
                  }
                }
              : undefined
          }
          className="w-touch-min h-touch-min items-center justify-center active:opacity-pressed"
        >
          <View
            className={cn(
              'w-6 h-6 rounded-full items-center justify-center',
              isTooltipOpen ? 'bg-primary-bg' : 'bg-surface-muted',
            )}
          >
            <AppIcon name="info" size={size} tone={tone} />
          </View>
        </Pressable>
      </View>

      {isTooltipOpen && anchorRect ? (
        <AppTooltip
          visible={isTooltipOpen}
          anchor={anchorRect}
          entry={entry}
          calculation={calculation}
          onClose={handleCloseTooltip}
          onOpenFullGuide={hasFullSheet ? handleOpenFullSheet : undefined}
          hasFullSheet={hasFullSheet}
        />
      ) : null}

      {sheetOpen ? (
        <HelpSheetModal
          visible={sheetOpen}
          entry={entry}
          calculation={calculation}
          onClose={() => setSheetOpen(false)}
        />
      ) : null}
    </>
  );
}
