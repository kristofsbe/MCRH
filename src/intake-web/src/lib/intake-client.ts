import {
  parseAccepted,
  parseProblem,
  type ProblemDetails,
  type PublicComplaintAccepted,
  type PublicComplaintRequest,
} from "./contracts";

export type SubmissionResult =
  | { kind: "accepted"; accepted: PublicComplaintAccepted }
  | { kind: "problem"; problem: ProblemDetails }
  | { kind: "invalid-response"; correlationId: string };

/** Longer than the server's own upstream timeout, so its answer arrives first. */
export const browserTimeoutMilliseconds = 20_000;

/** Rejects on network failure or timeout; the form treats both as "couldn't connect". */
export async function submitComplaint(
  payload: PublicComplaintRequest,
  correlationId: string,
  idempotencyKey: string,
  fetcher: typeof fetch = fetch,
): Promise<SubmissionResult> {
  const response = await fetcher("/api/intake/complaints", {
    method: "POST",
    headers: {
      Accept: "application/json, application/problem+json",
      "Content-Type": "application/json",
      "x-correlation-id": correlationId,
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(payload),
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(browserTimeoutMilliseconds),
  });

  const body: unknown = await response.json().catch(() => null);
  if (response.status === 202) {
    const accepted = parseAccepted(body);
    return accepted
      ? { kind: "accepted", accepted }
      : { kind: "invalid-response", correlationId };
  }

  const problem = parseProblem(body);
  return problem
    ? { kind: "problem", problem }
    : {
        kind: "invalid-response",
        correlationId:
          response.headers.get("x-correlation-id") || correlationId,
      };
}
