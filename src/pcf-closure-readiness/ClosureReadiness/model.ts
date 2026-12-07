export const CLOSURE_READINESS_VALUES = {
  unknown: 100000000,
  blocked: 100000001,
  warning: 100000002,
  ready: 100000003,
} as const;

export type ReadinessState =
  "blocked" | "empty" | "error" | "loading" | "permission" | "ready" | "unknown" | "warning";

export interface ClosureReason {
  code?: string;
  message: string;
}

export interface ReasonGroups {
  blockers: ClosureReason[];
  warnings: ClosureReason[];
}

export interface ClosureViewModel {
  blockerCount: number;
  evaluatedAt: Date | null;
  evaluationVersion?: string;
  reasons?: ReasonGroups;
  state: ReadinessState;
  warningCount: number;
}

export interface CachedClosureValues {
  blockerCount: number | null;
  closureReadiness: number | null;
  evaluatedAt: Date | null;
  warningCount: number | null;
}

export interface ClosureApiPayload {
  BlockingConditionsJson: string;
  EvaluatedAtUtc: string;
  EvaluationVersion: string;
  ReadyForClosure: boolean;
  RiskLevel: number;
  WarningsJson: string;
}

const REASON_CODE_KEYS = ["code", "Code"] as const;
const REASON_MESSAGE_KEYS = [
  "message",
  "Message",
  "description",
  "Description",
  "title",
  "Title",
] as const;

export function normalizeCount(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return 0;
  }

  return Math.floor(value);
}

export function fromCachedValues(values: CachedClosureValues): ClosureViewModel {
  const blockerCount = normalizeCount(values.blockerCount);
  const warningCount = normalizeCount(values.warningCount);
  const state = mapChoiceToState(values.closureReadiness);

  return {
    blockerCount,
    evaluatedAt: validDateOrNull(values.evaluatedAt),
    state,
    warningCount,
  };
}

export function fromApiPayload(payload: ClosureApiPayload): ClosureViewModel {
  assertPayloadShape(payload);

  const blockers = parseReasons(payload.BlockingConditionsJson);
  const warnings = parseReasons(payload.WarningsJson);
  const evaluatedAt = new Date(payload.EvaluatedAtUtc);

  if (Number.isNaN(evaluatedAt.getTime())) {
    throw new Error("The closure API returned an invalid evaluation timestamp.");
  }

  const state: ReadinessState = !payload.ReadyForClosure
    ? "blocked"
    : warnings.length > 0
      ? "warning"
      : "ready";

  return {
    blockerCount: blockers.length,
    evaluatedAt,
    evaluationVersion: payload.EvaluationVersion,
    reasons: { blockers, warnings },
    state,
    warningCount: warnings.length,
  };
}

export function parseReasons(value: string): ClosureReason[] {
  if (value.trim() === "") {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    throw new Error("The closure API returned malformed reason JSON.");
  }

  if (!Array.isArray(parsed)) {
    throw new Error("The closure API reason JSON must be an array.");
  }

  return parsed.map((entry, index) => parseReason(entry, index));
}

function mapChoiceToState(value: number | null): ReadinessState {
  switch (value) {
    case CLOSURE_READINESS_VALUES.blocked:
      return "blocked";
    case CLOSURE_READINESS_VALUES.warning:
      return "warning";
    case CLOSURE_READINESS_VALUES.ready:
      return "ready";
    case CLOSURE_READINESS_VALUES.unknown:
      return "unknown";
    default:
      return value === null ? "empty" : "unknown";
  }
}

function parseReason(entry: unknown, index: number): ClosureReason {
  if (typeof entry === "string" && entry.trim() !== "") {
    return { message: entry.trim() };
  }

  if (!isRecord(entry)) {
    throw new Error(`Closure API reason ${index + 1} is not a supported value.`);
  }

  const code = firstNonEmptyString(entry, REASON_CODE_KEYS);
  const message = firstNonEmptyString(entry, REASON_MESSAGE_KEYS) ?? code;
  if (message === undefined) {
    throw new Error(`Closure API reason ${index + 1} has no displayable text.`);
  }

  return code === undefined ? { message } : { code, message };
}

function assertPayloadShape(payload: ClosureApiPayload): void {
  if (
    typeof payload !== "object" ||
    payload === null ||
    typeof payload.ReadyForClosure !== "boolean" ||
    typeof payload.RiskLevel !== "number" ||
    typeof payload.BlockingConditionsJson !== "string" ||
    typeof payload.WarningsJson !== "string" ||
    typeof payload.EvaluatedAtUtc !== "string" ||
    typeof payload.EvaluationVersion !== "string" ||
    payload.EvaluationVersion.trim() === ""
  ) {
    throw new Error("The closure API response has an unexpected shape.");
  }
}

function firstNonEmptyString(
  value: Record<string, unknown>,
  keys: readonly string[],
): string | undefined {
  for (const key of keys) {
    const candidate = value[key];
    if (typeof candidate === "string" && candidate.trim() !== "") {
      return candidate.trim();
    }
  }

  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validDateOrNull(value: Date | null): Date | null {
  return value !== null && !Number.isNaN(value.getTime()) ? value : null;
}
