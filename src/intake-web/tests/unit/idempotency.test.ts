import { webcrypto } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import {
  clearIdempotencyKey,
  getIdempotencyKey,
} from "../../src/lib/idempotency";
import { validComplaint } from "../fixtures/complaint";

class MemoryStorage {
  readonly values = new Map<string, string>();
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
  removeItem(key: string): void {
    this.values.delete(key);
  }
}

beforeAll(() => {
  if (!globalThis.crypto)
    Object.defineProperty(globalThis, "crypto", { value: webcrypto });
});

describe("retry-safe idempotency", () => {
  it("reuses the key for an unchanged payload", async () => {
    const storage = new MemoryStorage();
    const first = await getIdempotencyKey(validComplaint, storage);
    const retry = await getIdempotencyKey({ ...validComplaint }, storage);
    expect(retry).toBe(first);
    expect(first).toMatch(/^intake-[0-9a-f-]+$/);
  });

  it("uses a new key when complaint content changes", async () => {
    const storage = new MemoryStorage();
    const first = await getIdempotencyKey(validComplaint, storage);
    const changed = await getIdempotencyKey(
      { ...validComplaint, itemNumber: "ITEM-101" },
      storage,
    );
    expect(changed).not.toBe(first);
  });

  it("clears the stored key only after acceptance", async () => {
    const storage = new MemoryStorage();
    const first = await getIdempotencyKey(validComplaint, storage);
    await clearIdempotencyKey(validComplaint, storage);
    const next = await getIdempotencyKey(validComplaint, storage);
    expect(next).not.toBe(first);
  });
});
