// Shared Recharts presentation so every chart reads as one system.
export const AXIS_TICK = { fill: "var(--chart-axis)", fontSize: 11 } as const;
export const AXIS_LINE = { stroke: "var(--chart-grid)" } as const;
export const GRID = { stroke: "var(--chart-grid)", strokeDasharray: "3 3", vertical: false } as const;
// The tooltip follows the pointer exactly: Recharts' default 400 ms glide trails the reading being inspected.
export const TOOLTIP = {
  isAnimationActive: false,
  allowEscapeViewBox: { x: false, y: false },
  wrapperStyle: { zIndex: 12, maxWidth: "calc(100vw - 40px)", pointerEvents: "none" as const },
  cursor: { stroke: "var(--chart-axis-subtle)", strokeWidth: 1 },
} as const;
export const BAR_CURSOR = { fill: "var(--surface-2)" } as const;
