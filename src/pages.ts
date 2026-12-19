import type { AppIconName } from "./components/icons/AppIcon";

export type PageId = "simple" | "detailed" | "live" | "history" | "scoreboard" | "operations";

export type PageGroup = "Weather" | "Verification" | "System";

export const PAGES: Array<{ id: PageId; label: string; short: string; icon: AppIconName; group: PageGroup }> = [
  { id: "simple", label: "Simple Weather", short: "Simple", icon: "sun", group: "Weather" },
  { id: "detailed", label: "Detailed Weather", short: "Detail", icon: "wind", group: "Weather" },
  { id: "live", label: "Live Comparison", short: "Compare", icon: "layers", group: "Weather" },
  { id: "history", label: "Historical Analytics", short: "History", icon: "calendar", group: "Verification" },
  { id: "scoreboard", label: "Scoreboard", short: "Scores", icon: "bar-chart", group: "Verification" },
  { id: "operations", label: "Operations", short: "Ops", icon: "database", group: "System" },
];

// Old single-page section anchors keep working as deep links.
const LEGACY_HASHES: Record<string, PageId> = {
  overview: "detailed",
  "live-source-analytics": "live",
  "weather-workspace": "history",
  "forecast-analysis": "history",
  "source-performance": "scoreboard",
  "sources-health": "operations",
  "source-comparison": "operations",
};

export function pageFromHash(hash: string): PageId {
  const clean = hash.replace(/^#/, "");
  const page = PAGES.find((p) => p.id === clean)?.id;
  if (page) return page;
  return Object.hasOwn(LEGACY_HASHES, clean) ? LEGACY_HASHES[clean] : "simple";
}
