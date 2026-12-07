import type { Tone } from "../display";

interface StatusPillProps {
  value: string;
  tone?: Tone;
}

export function StatusPill({ value, tone = "neutral" }: StatusPillProps) {
  return <span className={`status-pill status-pill--${tone}`}>{value}</span>;
}
