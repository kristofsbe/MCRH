import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createSyntheticDataProvider,
  providerFromEnvironment,
  wait,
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

describe("wait", () => {
  afterEach(() => vi.useRealTimers());

  it("rejects at once when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(wait(10_000, controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  it("rejects when aborted while waiting", async () => {
    const controller = new AbortController();
    const waiting = wait(10_000, controller.signal);
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
  });

  it("removes its abort listener once the time has passed", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const removeListener = vi.spyOn(controller.signal, "removeEventListener");
    const waiting = wait(100, controller.signal);
    vi.advanceTimersByTime(100);

    await expect(waiting).resolves.toBeUndefined();
    expect(removeListener).toHaveBeenCalledWith("abort", expect.any(Function));
  });
});
