import type { PublicComplaintRequest } from "./contracts";

const storagePrefix = "mcrh:intake:";

function canonicalPayload(payload: PublicComplaintRequest): string {
  return JSON.stringify(
    Object.entries(payload)
      .sort(([left], [right]) => left.localeCompare(right))
      .reduce<Record<string, unknown>>((result, [key, value]) => {
        result[key] = value;
        return result;
      }, {}),
  );
}

async function payloadDigest(payload: PublicComplaintRequest): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalPayload(payload));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function getIdempotencyKey(
  payload: PublicComplaintRequest,
  storage: Pick<Storage, "getItem" | "setItem"> = sessionStorage,
): Promise<string> {
  const digest = await payloadDigest(payload);
  const storageKey = `${storagePrefix}${digest}`;
  const existing = storage.getItem(storageKey);
  if (existing) return existing;

  const generated = `intake-${crypto.randomUUID()}`;
  storage.setItem(storageKey, generated);
  return generated;
}

export async function clearIdempotencyKey(
  payload: PublicComplaintRequest,
  storage: Pick<Storage, "removeItem"> = sessionStorage,
): Promise<void> {
  storage.removeItem(`${storagePrefix}${await payloadDigest(payload)}`);
}
