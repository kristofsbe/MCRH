import { describe, expect, it } from "vitest";

import { cachedFingerprint, readCachedData } from "../ClosureReadiness/cachedData";
import { CLOSURE_READINESS_VALUES } from "../ClosureReadiness/model";
import { createInputs } from "./mocks";

describe("cached input adapter", () => {
  it("projects canonical cached columns", () => {
    const inputs = createInputs();
    expect(readCachedData(inputs)).toMatchObject({
      kind: "ready",
      model: { blockerCount: 2, state: "blocked", warningCount: 1 },
    });
    expect(cachedFingerprint(inputs)).toContain(String(CLOSURE_READINESS_VALUES.blocked));
  });

  it("returns permission when a cached column is unreadable", () => {
    const inputs = createInputs();
    inputs.closureReadiness.security = { editable: false, readable: false, secured: true };
    expect(readCachedData(inputs)).toEqual({ kind: "permission" });
  });

  it("returns error when the framework reports an input error", () => {
    const inputs = createInputs();
    inputs.warningCount.error = true;
    expect(readCachedData(inputs)).toEqual({ kind: "error" });
  });
});
