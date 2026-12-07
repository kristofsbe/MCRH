interface StatusPillProps {
  value: string;
  tone?: "neutral" | "positive" | "warning" | "danger" | "info";
}

export function StatusPill({ value, tone = "neutral" }: StatusPillProps) {
  return <span className={`status-pill status-pill--${tone}`}>{value}</span>;
}
