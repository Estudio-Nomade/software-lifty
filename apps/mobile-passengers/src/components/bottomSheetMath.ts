/**
 * Bottom sheet geometry when the sheet is bottom-anchored
 * (`position: 'absolute', bottom: bottomOffset`) with fixed `height: expanded`.
 *
 * Collapsed = push the sheet down by (expanded - collapsed) so only the top
 * strip stays on screen. Expanded = translateY 0.
 * Adapted from apps/mobile (driver) — same math, passenger theme.
 */
export function bottomSheetTranslateRange(
  collapsedHeight: number,
  expandedHeight: number,
): { collapsedTranslateY: number; expandedTranslateY: number } {
  const collapsed = Math.max(0, collapsedHeight);
  const expanded = Math.max(expandedHeight, collapsed);
  return {
    collapsedTranslateY: Math.max(0, expanded - collapsed),
    expandedTranslateY: 0,
  };
}

/** Expanded height as a fraction of the map area above bottomOffset. */
export function bottomSheetExpandedHeight(
  screenHeight: number,
  bottomOffset: number,
  fraction = 0.52,
): number {
  const mapArea = Math.max(0, screenHeight - bottomOffset);
  return Math.round(mapArea * fraction);
}
