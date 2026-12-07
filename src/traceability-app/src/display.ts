import type { ClosureReadiness, IntegrationState } from "./contracts";

export type Tone = "neutral" | "positive" | "warning" | "danger" | "info";

const utcDateTime = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
  timeZoneName: "short",
});

/** e.g. "Jul 13, 06:30 PM UTC". */
export function formatUtcDateTime(value: string): string {
  return utcDateTime.format(new Date(value));
}

export function integrationTone(state: IntegrationState): Tone {
  if (state === "Complete") return "positive";
  if (state === "Failed") return "danger";
  if (state === "NotRequired") return "neutral";
  return "warning";
}

export function closureTone(state: ClosureReadiness): Tone {
  if (state === "Ready") return "positive";
  if (state === "Blocked") return "danger";
  if (state === "Warning") return "warning";
  return "neutral";
}
