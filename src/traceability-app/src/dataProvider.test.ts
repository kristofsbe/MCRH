import { describe, expect, it } from "vitest";
import {
  createSyntheticDataProvider,
  providerFromEnvironment,
} from "./dataProvider";
import { WorkbenchLoadError } from "./types";

describe("synthetic workbench provider", () => {
  const provider = createSyntheticDataProvider(0);

  it("returns a complete read-only demo dataset", async () => {
    const result = await provider.load("ready");
    expect(result.complaints).toHaveLength(5);
    expect(result.stale).toBe(false);
  });

  it("defaults an unset local data mode to the safe synthetic provider", async () => {
    const result = await providerFromEnvironment().load("ready");
    expect(result.complaints).toHaveLength(5);
  });

  it("returns an explicit offline snapshot state", async () => {
    const result = await provider.load("offline");
    expect(result.stale).toBe(true);
    expect(result.notice).toContain("Offline demo");
    expect(result.complaints).toHaveLength(5);
  });

  it.each(["permission", "error"] as const)(
    "returns a classified %s failure",
    async (state) => {
      await expect(provider.load(state)).rejects.toMatchObject({
        name: "WorkbenchLoadError",
        kind: state,
      } satisfies Partial<WorkbenchLoadError>);
    },
  );
});
