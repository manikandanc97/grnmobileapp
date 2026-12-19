import React, {
  ComponentRef,
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useMemo,
} from 'react';
import {
  FlatList,
  FlatListProps,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  ScrollViewProps,
} from 'react-native';

export interface BottomSheetScrollContextValue {
  updateScrollOffset: (y: number) => void;
}

export const BottomSheetScrollContext = createContext<BottomSheetScrollContextValue | null>(null);

export function useBottomSheetScroll(options?: {
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
}) {
  const ctx = useContext(BottomSheetScrollContext);
  const externalOnScroll = options?.onScroll;

  useEffect(() => {
    return () => {
      ctx?.updateScrollOffset(0);
    };
  }, [ctx]);

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      ctx?.updateScrollOffset(event.nativeEvent.contentOffset.y);
      externalOnScroll?.(event);
    },
    [ctx, externalOnScroll],
  );

  return useMemo(
    () => ({
      onScroll,
      scrollEventThrottle: 16 as const,
      bounces: false as const,
      overScrollMode: 'never' as const,
      keyboardShouldPersistTaps: 'handled' as const,
      keyboardDismissMode: 'none' as const,
    }),
    [onScroll],
  );
}

export const BottomSheetScrollView = forwardRef<
  ComponentRef<typeof ScrollView>,
  ScrollViewProps
>(function BottomSheetScrollView({ onScroll, ...props }, ref) {
  const scrollProps = useBottomSheetScroll({ onScroll });
  return <ScrollView ref={ref} {...scrollProps} {...props} />;
});

export function BottomSheetFlatList<ItemT>({
  onScroll,
  ...props
}: FlatListProps<ItemT>) {
  const scrollProps = useBottomSheetScroll({ onScroll });
  return <FlatList {...scrollProps} {...props} />;
}
