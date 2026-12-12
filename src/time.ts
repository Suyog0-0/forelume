export function formatNpt(timestamp: string): string {
  return new Date(timestamp).toLocaleString("en-GB", {
    timeZone: "Asia/Kathmandu", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
  });
}

export function formatNptDetailed(timestamp: string): string {
  return new Date(timestamp).toLocaleString("en-GB", {
    timeZone: "Asia/Kathmandu", dateStyle: "medium", timeStyle: "short",
  });
}

export function ageText(minutes: number | null | undefined): string {
  if (minutes == null) return "no data";
  if (!Number.isFinite(minutes) || minutes < 0) return "age unavailable";
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)} h ${minutes % 60} min ago`;
}
