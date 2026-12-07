import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/600.css";

export const VIDEO = {
  width: 1920,
  height: 1080,
  fps: 30,
  transitionFrames: 15,
} as const;

export const colors = {
  background: "#F5F7FA",
  surface: "#FFFFFF",
  ink: "#16202C",
  muted: "#5A6573",
  faint: "#9AA4B1",
  line: "#C9D1DB",
  grid: "#E6EAF0",
  accent: "#1F5FD1",
  accentSoft: "#E4EDFC",
  danger: "#C8372D",
  dangerSoft: "#FBE7E5",
  warning: "#B26A00",
  warningSoft: "#FDF1DC",
  success: "#18834A",
  successSoft: "#E1F4E8",
  design: "#6B4FB8",
  designSoft: "#EEE9FA",
} as const;

export type Tone = "neutral" | "accent" | "danger" | "warning" | "success" | "design" | "muted";

export const toneColors: Record<Tone, { stroke: string; fill: string; text: string }> = {
  neutral: { stroke: colors.line, fill: colors.surface, text: colors.ink },
  accent: { stroke: colors.accent, fill: colors.accentSoft, text: colors.accent },
  danger: { stroke: colors.danger, fill: colors.dangerSoft, text: colors.danger },
  warning: { stroke: colors.warning, fill: colors.warningSoft, text: colors.warning },
  success: { stroke: colors.success, fill: colors.successSoft, text: colors.success },
  design: { stroke: colors.design, fill: colors.designSoft, text: colors.design },
  muted: { stroke: colors.grid, fill: "#EEF1F5", text: colors.faint },
};

export const fonts = {
  sans: '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif',
  mono: '"JetBrains Mono", ui-monospace, "SFMono-Regular", Menlo, monospace',
} as const;

export const type = {
  title: 88,
  headline: 52,
  sub: 30,
  boxTitle: 30,
  body: 26,
  mono: 24,
  small: 22,
} as const;

export const radius = 14;
