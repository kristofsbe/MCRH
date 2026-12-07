// @vitest-environment happy-dom

import { beforeEach, describe, expect, inject, it, vi } from "vitest";
import { initIntakeForm } from "../../src/scripts/intake-form";
import type { SubmissionResult } from "../../src/lib/intake-client";
import { fieldLimits } from "../../src/lib/validation";
import { acceptedComplaint } from "../fixtures/complaint";

// The real ComplaintForm.astro markup, rendered by tests/setup/render-form.ts.
const formMarkup = inject("complaintFormMarkup");

function input(
  name: string,
): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement {
  return document.querySelector(`[name="${name}"]`)!;
}

function fillValidForm(): void {
  input("reporterName").value = "Taylor Example";
  input("reporterEmail").value = "taylor@example.test";
  input("company").value = "Example Manufacturing";
  input("legalEntity").value = "be01";
  input("itemNumber").value = "ITEM-100";
  input("serialNumber").value = "SERIAL-200";
  input("batchNumber").value = "BATCH-300";
  input("description").value =
    "A synthetic product stopped during a controlled test.";
  input("perceivedSeverity").value = "Major";
  input("customerImpact").value = "Synthetic downtime.";
  (input("consentAccepted") as HTMLInputElement).checked = true;
}

function submit(): void {
  document.querySelector<HTMLFormElement>("form")!.requestSubmit();
}

beforeEach(() => {
  document.body.innerHTML = formMarkup;
  sessionStorage.clear();
});

describe("accessible complaint form", () => {
  it("shows a linked error summary and field errors", () => {
    const submitter = vi.fn();
    initIntakeForm(document, submitter);
    submit();

    const summary = document.querySelector<HTMLElement>("#error-summary")!;
    expect(summary.hidden).toBe(false);
    expect(document.activeElement).toBe(summary);
    expect(summary.querySelector("a")?.getAttribute("href")).toBe(
      "#reporterName",
    );
    expect(input("reporterName").getAttribute("aria-invalid")).toBe("true");
    expect(submitter).not.toHaveBeenCalled();
  });

  it("announces pending and prevents a double submission", async () => {
    let resolveSubmission: ((result: SubmissionResult) => void) | undefined;
    const submitter = vi.fn(
      () =>
        new Promise<SubmissionResult>(
          (resolve) => (resolveSubmission = resolve),
        ),
    );
    fillValidForm();
    initIntakeForm(document, submitter);
    document.querySelector<HTMLFormElement>("form")!.requestSubmit();
    document.querySelector<HTMLFormElement>("form")!.requestSubmit();

    await vi.waitFor(() => expect(submitter).toHaveBeenCalledOnce());

    expect(submitter).toHaveBeenCalledOnce();
    expect(
      document.querySelector<HTMLButtonElement>("#submit-button")!.disabled,
    ).toBe(true);
    expect(document.querySelector("#form-status")!.textContent).toContain(
      "being submitted",
    );
    resolveSubmission?.({ kind: "accepted", accepted: acceptedComplaint });
    await vi.waitFor(() =>
      expect(
        document.querySelector<HTMLElement>("#success-panel")!.hidden,
      ).toBe(false),
    );
  });

  it("renders only the public success reference and correlation", async () => {
    fillValidForm();
    initIntakeForm(
      document,
      vi
        .fn()
        .mockResolvedValue({ kind: "accepted", accepted: acceptedComplaint }),
    );
    submit();

    await vi.waitFor(() =>
      expect(
        document.querySelector<HTMLElement>("#success-panel")!.hidden,
      ).toBe(false),
    );

    expect(document.querySelector<HTMLElement>("#success-panel")!.hidden).toBe(
      false,
    );
    expect(document.querySelector("#complaint-reference")!.textContent).toBe(
      "QC-1001",
    );
    expect(
      document.querySelector("#success-correlation")!.textContent,
    ).toContain("correlation-test-1001");
    expect(document.querySelector<HTMLFormElement>("form")!.hidden).toBe(true);
  });

  it("shows duplicate state without offering retry", async () => {
    fillValidForm();
    initIntakeForm(
      document,
      vi.fn().mockResolvedValue({
        kind: "problem",
        problem: {
          type: "/problems/duplicate",
          title: "Duplicate",
          status: 409,
          code: "DUPLICATE",
          correlationId: "corr-duplicate",
        },
      }),
    );
    submit();
    await vi.waitFor(() =>
      expect(
        document.querySelector("#submission-error-title")!.textContent,
      ).toContain("already received"),
    );
    expect(
      document.querySelector("#submission-error-title")!.textContent,
    ).toContain("already received");
    expect(
      document.querySelector<HTMLButtonElement>("#retry-button")!.hidden,
    ).toBe(true);
  });

  it("retries a throttled complaint with the same idempotency key", async () => {
    fillValidForm();
    const submitter = vi
      .fn()
      .mockResolvedValueOnce({
        kind: "problem",
        problem: {
          type: "/problems/throttled",
          title: "Throttled",
          status: 429,
          code: "THROTTLED",
          correlationId: "corr-throttled",
          retryAfterSeconds: 0,
        },
      })
      .mockResolvedValueOnce({ kind: "accepted", accepted: acceptedComplaint });
    initIntakeForm(document, submitter);
    submit();
    const retryButton =
      document.querySelector<HTMLButtonElement>("#retry-button")!;
    await vi.waitFor(() => expect(retryButton.hidden).toBe(false));
    retryButton.click();
    await vi.waitFor(() => expect(submitter).toHaveBeenCalledTimes(2));

    expect(submitter).toHaveBeenCalledTimes(2);
    expect(submitter.mock.calls[1]![2]).toBe(submitter.mock.calls[0]![2]);
    expect(submitter.mock.calls[1]![1]).not.toBe(submitter.mock.calls[0]![1]);
  });

  it("preserves the form and offers retry after a network failure", async () => {
    fillValidForm();
    initIntakeForm(
      document,
      vi.fn().mockRejectedValue(new Error("synthetic offline")),
    );
    submit();
    await vi.waitFor(() =>
      expect(
        document.querySelector("#submission-error-title")!.textContent,
      ).toContain("connect"),
    );
    expect(
      document.querySelector("#submission-error-title")!.textContent,
    ).toContain("connect");
    expect(
      document.querySelector<HTMLButtonElement>("#retry-button")!.hidden,
    ).toBe(false);
    expect(input("description").value).toContain("synthetic product");
  });

  it("updates character counts and uppercases the legal entity", () => {
    initIntakeForm(document, vi.fn());
    input("legalEntity").value = "nl01";
    input("legalEntity").dispatchEvent(new Event("input", { bubbles: true }));
    input("description").value = "Synthetic";
    input("description").dispatchEvent(new Event("input", { bubbles: true }));
    expect(input("legalEntity").value).toBe("NL01");
    expect(
      document.querySelector('[data-count-for="description"]')!.textContent,
    ).toContain("9");
  });

  it("renders maxlength attributes from the shared field limits", () => {
    for (const [field, limit] of Object.entries(fieldLimits)) {
      if (field === "sourcePage") continue;
      expect(input(field).getAttribute("maxlength"), field).toBe(
        String(limit.max),
      );
    }
    expect(
      document.querySelector('[data-count-for="description"]')!.textContent,
    ).toBe("0 / 2,000");
  });

  it("does not offer retry when the service rejects the details", async () => {
    fillValidForm();
    initIntakeForm(
      document,
      vi.fn().mockResolvedValue({
        kind: "problem",
        problem: {
          type: "/problems/permanent-contract",
          title: "Rejected",
          status: 400,
          code: "PERMANENT_CONTRACT",
          correlationId: "corr-400",
        },
      }),
    );
    submit();
    await vi.waitFor(() =>
      expect(
        document.querySelector<HTMLElement>("#submission-error")!.hidden,
      ).toBe(false),
    );
    expect(
      document.querySelector<HTMLButtonElement>("#retry-button")!.hidden,
    ).toBe(true);
    expect(
      document.querySelector<HTMLButtonElement>("#submit-button")!.disabled,
    ).toBe(false);
  });

  it("keeps Submit disabled while a Retry-After countdown runs", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    try {
      fillValidForm();
      const submitter = vi.fn().mockResolvedValue({
        kind: "problem",
        problem: {
          type: "/problems/throttled",
          title: "Throttled",
          status: 429,
          code: "THROTTLED",
          correlationId: "corr-throttled",
          retryAfterSeconds: 2,
        },
      });
      initIntakeForm(document, submitter);
      submit();
      const submitButton =
        document.querySelector<HTMLButtonElement>("#submit-button")!;
      const retryButton =
        document.querySelector<HTMLButtonElement>("#retry-button")!;
      await vi.waitFor(() => expect(retryButton.hidden).toBe(false));

      expect(submitButton.disabled).toBe(true);
      expect(retryButton.disabled).toBe(true);
      submit();
      expect(submitter).toHaveBeenCalledOnce();

      vi.advanceTimersByTime(2000);
      expect(submitButton.disabled).toBe(false);
      expect(retryButton.disabled).toBe(false);
      expect(retryButton.textContent).toBe("Try again");
    } finally {
      vi.useRealTimers();
    }
  });

  it("focuses the error summary without a competing live region", () => {
    initIntakeForm(document, vi.fn());
    submit();
    const summary = document.querySelector<HTMLElement>("#error-summary")!;
    expect(document.activeElement).toBe(summary);
    expect(summary.hasAttribute("role")).toBe(false);
    expect(
      document.querySelector("#submission-error")!.hasAttribute("role"),
    ).toBe(false);
  });
});
