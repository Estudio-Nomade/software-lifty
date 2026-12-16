import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';
import { bottomSheetTranslateRange } from './bottomSheetMath';

interface BottomSheetProps {
  /** [collapsedHeight, expandedHeight] — content height above bottomOffset. */
  snapPoints: [number, number];
  /** Distance from screen bottom (safe area / tab bar). Default 0. */
  bottomOffset?: number;
  horizontalInset?: number;
  peekerLabel?: string;
  peekerTitle?: string;
  peekerValue?: string;
  children: React.ReactNode;
  onSnapChange?: (index: number) => void;
  /** Start expanded (index 1). Default collapsed. */
  initialSnapIndex?: 0 | 1;
}

/**
 * Lightweight 2-snap bottom sheet (handle drag only).
 * Port of driver BottomSheet — RN Text, passenger tokens.
 */
export function BottomSheet({
  snapPoints,
  bottomOffset = 0,
  horizontalInset = 0,
  peekerLabel,
  peekerTitle,
  peekerValue,
  children,
  onSnapChange,
  initialSnapIndex = 0,
}: BottomSheetProps) {
  const [collapsedHeight, expandedHeight] = snapPoints;
  const { collapsedTranslateY, expandedTranslateY } = useMemo(
    () => bottomSheetTranslateRange(collapsedHeight, expandedHeight),
    [collapsedHeight, expandedHeight],
  );

  const collapsedY = collapsedTranslateY;
  const expandedY = expandedTranslateY;

  const translateY = useRef(
    new Animated.Value(initialSnapIndex === 1 ? expandedY : collapsedY),
  ).current;
  const dragStartY = useRef(initialSnapIndex === 1 ? expandedY : collapsedY);
  const [snapIndex, setSnapIndex] = useState(initialSnapIndex);
  const snapIndexRef = useRef(initialSnapIndex);
  const collapsedYRef = useRef(collapsedY);
  const expandedYRef = useRef(expandedY);
  collapsedYRef.current = collapsedY;
  expandedYRef.current = expandedY;

  const snapTo = useCallback(
    (index: number) => {
      const target = index === 0 ? collapsedYRef.current : expandedYRef.current;
      Animated.spring(translateY, {
        toValue: target,
        damping: 50,
        stiffness: 300,
        mass: 0.5,
        useNativeDriver: true,
      }).start();
    },
    [translateY],
  );

  const notifySnap = useCallback(
    (index: 0 | 1) => {
      snapIndexRef.current = index;
      setSnapIndex(index);
      onSnapChange?.(index);
    },
    [onSnapChange],
  );

  useEffect(() => {
    const target = snapIndexRef.current === 0 ? collapsedY : expandedY;
    translateY.setValue(target);
  }, [translateY, collapsedY, expandedY]);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) =>
          Math.abs(g.dy) > 4 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          translateY.stopAnimation((value) => {
            dragStartY.current = value;
          });
        },
        onPanResponderMove: (_, gestureState) => {
          const minY = expandedYRef.current;
          const maxY = collapsedYRef.current;
          const next = dragStartY.current + gestureState.dy;
          translateY.setValue(Math.max(minY, Math.min(maxY, next)));
        },
        onPanResponderRelease: (_, gestureState) => {
          const minY = expandedYRef.current;
          const maxY = collapsedYRef.current;
          const currentY = Math.max(minY, Math.min(maxY, dragStartY.current + gestureState.dy));
          const mid = (maxY + minY) / 2;
          let nextIndex: 0 | 1;
          if (gestureState.vy < -0.35) {
            nextIndex = 1;
          } else if (gestureState.vy > 0.35) {
            nextIndex = 0;
          } else {
            nextIndex = currentY < mid ? 1 : 0;
          }
          snapTo(nextIndex);
          notifySnap(nextIndex);
        },
      }),
    [translateY, snapTo, notifySnap],
  );

  const overlayOpacity = useMemo(
    () =>
      translateY.interpolate({
        inputRange: collapsedY > expandedY ? [expandedY, collapsedY] : [0, 1],
        outputRange: [1, 0],
        extrapolate: 'clamp',
      }),
    [translateY, collapsedY, expandedY],
  );

  const handleOverlayPress = useCallback(() => {
    snapTo(0);
    notifySnap(0);
  }, [snapTo, notifySnap]);

  const collapsed = snapIndex === 0;
  const title = peekerTitle?.trim() ?? '';
  const value = peekerValue?.trim() ?? '';
  const hasTwoPart = title.length > 0 || value.length > 0;
  const label = peekerLabel?.trim() || 'Deslizá para ver más';
  const a11yLabel = hasTwoPart ? [title, value].filter(Boolean).join(' ').trim() || label : label;
  const inset = Math.max(0, horizontalInset);

  return (
    <>
      <Animated.View
        style={[
          styles.overlay,
          { opacity: overlayOpacity, bottom: bottomOffset },
          { pointerEvents: snapIndex === 1 ? 'auto' : 'none' },
        ]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={handleOverlayPress} />
      </Animated.View>
      <Animated.View
        style={[
          styles.sheet,
          inset > 0 ? styles.sheetFloating : null,
          {
            left: inset,
            right: inset,
            bottom: bottomOffset,
            height: expandedHeight,
            transform: [{ translateY }],
          },
        ]}
      >
        <View
          style={styles.grabber}
          {...panResponder.panHandlers}
          accessibilityRole="adjustable"
          accessibilityLabel={
            collapsed ? `${a11yLabel}. Deslizá hacia arriba` : 'Deslizá hacia abajo para cerrar'
          }
        >
          <View style={styles.handle} />
          {collapsed &&
            (hasTwoPart ? (
              <View style={styles.peekerRow}>
                {title.length > 0 ? (
                  <Text style={styles.peekerTitle} numberOfLines={1}>
                    {title}
                  </Text>
                ) : null}
                {value.length > 0 ? (
                  <Text
                    style={styles.peekerValue}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.85}
                  >
                    {value}
                  </Text>
                ) : null}
              </View>
            ) : (
              <Text style={styles.peekerText} numberOfLines={1}>
                {label}
              </Text>
            ))}
        </View>
        <View
          style={[styles.body, collapsed && styles.bodyCollapsed]}
          pointerEvents={collapsed ? 'none' : 'auto'}
        >
          {children}
        </View>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: theme.colors.overlay,
    zIndex: 20,
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: theme.radius.xl,
    borderTopRightRadius: theme.radius.xl,
    ...theme.elevation.sheet,
    zIndex: 30,
    overflow: 'hidden',
  },
  sheetFloating: {
    borderRadius: theme.radius.xl,
    ...theme.elevation.float,
  },
  grabber: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: theme.spacing.sm + 2,
    paddingBottom: theme.spacing.xs,
    paddingHorizontal: theme.spacing.md,
    gap: 6,
    minHeight: 48,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: theme.radius.full,
    backgroundColor: theme.colors.surfaceMuted,
  },
  peekerText: {
    width: '100%',
    textAlign: 'center',
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.medium,
    color: theme.colors.deepBlue,
  },
  peekerRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'center',
    gap: theme.spacing.xs + 2,
    paddingHorizontal: theme.spacing.xs,
  },
  peekerTitle: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: theme.fontSize.sm,
    fontFamily: theme.fontFamily.medium,
    color: theme.colors.mediumGray,
  },
  peekerValue: {
    flexShrink: 1,
    textAlign: 'center',
    fontSize: theme.fontSize.md,
    fontFamily: theme.fontFamily.semibold,
    color: theme.colors.primary,
  },
  body: {
    flex: 1,
    minHeight: 0,
  },
  bodyCollapsed: {
    opacity: 0,
  },
});
