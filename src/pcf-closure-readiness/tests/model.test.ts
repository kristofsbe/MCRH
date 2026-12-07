import { describe, expect, it } from "vitest";

import {
  CLOSURE_READINESS_VALUES,
  fromApiPayload,
  fromCachedValues,
  normalizeCount,
  parseReasons,
  type ClosureApiPayload,
} from "../ClosureReadiness/model";

const basePayload: ClosureApiPayload = {
  BlockingConditionsJson: "[]",
  EvaluatedAtUtc: "2026-07-13T20:30:00Z",
  EvaluationVersion: "1.0.0",
  ReadyForClosure: true,
  WarningsJson: "[]",
};

describe("cached closure values", () => {
  it.each([
    [CLOSURE_READINESS_VALUES.unknown, "unknown"],
    [CLOSURE_READINESS_VALUES.blocked, "blocked"],
    [CLOSURE_READINESS_VALUES.warning, "warning"],
    [CLOSURE_READINESS_VALUES.ready, "ready"],
    [987_654_321, "unknown"],
    [null, "empty"],
  ] as const)("maps choice %s to %s", (choice, expected) => {
    expect(
      fromCachedValues({
        blockerCount: 2,
        closureReadiness: choice,
        evaluatedAt: new Date("2026-07-13T20:30:00Z"),
        warningCount: 1,
      }),
    ).toMatchObject({ blockerCount: 2, state: expected, warningCount: 1 });
  });

  it("normalizes invalid counts and dates", () => {
    const result = fromCachedValues({
      blockerCount: Number.NaN,
      closureReadiness: CLOSURE_READINESS_VALUES.ready,
      evaluatedAt: new Date("invalid"),
      warningCount: -4,
    });

    expect(result).toMatchObject({ blockerCount: 0, evaluatedAt: null, warningCount: 0 });
    expect(normalizeCount(2.9)).toBe(2);
    expect(normalizeCount(undefined)).toBe(0);
    expect(normalizeCount(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("custom API response projection", () => {
  it("maps a blocked result with the reasons the custom API serializes", () => {
    const result = fromApiPayload({
      ...basePayload,
      BlockingConditionsJson: JSON.stringify([
        { code: "INVESTIGATION_OPEN", message: "Investigation is incomplete" },
        { code: "MANDATORY_TASK_OPEN", message: "A mandatory task remains open" },
      ]),
      ReadyForClosure: false,
      WarningsJson: JSON.stringify([
        { code: "CUSTOMER_CONTACT_STALE", message: "Customer contact is stale" },
      ]),
    });

    expect(result).toMatchObject({
      blockerCount: 2,
      evaluatedAt: new Date("2026-07-13T20:30:00Z"),
      evaluationVersion: "1.0.0",
      state: "blocked",
      warningCount: 1,
    });
    expect(result.reasons?.blockers[1]).toEqual({
      code: "MANDATORY_TASK_OPEN",
      message: "A mandatory task remains open",
    });
  });

  it("maps ready-with-warning and ready results from authoritative outputs", () => {
    expect(
      fromApiPayload({
        ...basePayload,
        WarningsJson: '[{"code":"ERP_SNAPSHOT_STALE","message":"Snapshot is stale"}]',
      }).state,
    ).toBe("warning");
    expect(fromApiPayload(basePayload).state).toBe("ready");
  });

  it("accepts empty strings as an empty reason collection", () => {
    expect(parseReasons("   ")).toEqual([]);
  });

  it.each([
    ["not-json", "malformed reason JSON"],
    ["{}", "must be an array"],
    ["[2]", "needs a code and a message"],
    ['["Investigation is incomplete"]', "needs a code and a message"],
    ['[{"code":"ROOT_CAUSE_MISSING"}]', "needs a code and a message"],
    ['[{"message":"Root cause is required"}]', "needs a code and a message"],
  ])("rejects invalid reason JSON %s", (value, message) => {
    expect(() => parseReasons(value)).toThrow(message);
  });

  it("rejects an invalid response shape", () => {
    expect(() => fromApiPayload({ ...basePayload, EvaluationVersion: "" })).toThrow(
      "unexpected shape",
    );
    expect(() => fromApiPayload({ ...basePayload, EvaluatedAtUtc: "not-a-date" })).toThrow(
      "invalid evaluation timestamp",
    );
  });
});
