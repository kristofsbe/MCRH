import { type IInputs } from "./generated/ManifestTypes";
import { fromCachedValues, type ClosureViewModel } from "./model";

export type CachedDataResult =
  { kind: "error" } | { kind: "permission" } | { kind: "ready"; model: ClosureViewModel };

export function readCachedData(inputs: IInputs): CachedDataResult {
  const properties = [
    inputs.closureReadiness,
    inputs.blockerCount,
    inputs.warningCount,
    inputs.closureEvaluatedAt,
  ];

  if (properties.some((property) => property.security?.readable === false)) {
    return { kind: "permission" };
  }

  if (properties.some((property) => property.error)) {
    return { kind: "error" };
  }

  return {
    kind: "ready",
    model: fromCachedValues({
      blockerCount: inputs.blockerCount.raw,
      closureReadiness: inputs.closureReadiness.raw,
      evaluatedAt: inputs.closureEvaluatedAt.raw,
      warningCount: inputs.warningCount.raw,
    }),
  };
}

export function cachedFingerprint(inputs: IInputs): string {
  return [
    inputs.closureReadiness.raw ?? "null",
    inputs.blockerCount.raw ?? "null",
    inputs.warningCount.raw ?? "null",
    inputs.closureEvaluatedAt.raw?.toISOString() ?? "null",
    inputs.closureReadiness.error,
    inputs.closureReadiness.security?.readable ?? true,
  ].join("|");
}
