// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";
import { initIntakeForm } from "../../src/scripts/intake-form";
import type { SubmissionResult } from "../../src/lib/intake-client";
import { acceptedComplaint } from "../fixtures/complaint";

function fixture(): string {
  return `
    <div id="error-summary" hidden tabindex="-1"><ul id="error-summary-list"></ul></div>
    <div id="submission-error" hidden tabindex="-1">
      <h3 id="submission-error-title"></h3><p id="submission-error-message"></p>
      <p id="submission-correlation" hidden></p><button id="retry-button" type="button" hidden></button>
    </div>
    <form id="intake-form">
      <input id="reporterName" name="reporterName"><p id="reporterName-error" hidden></p>
      <input id="reporterEmail" name="reporterEmail"><p id="reporterEmail-error" hidden></p>
      <input id="company" name="company"><p id="company-error" hidden></p>
      <input id="legalEntity" name="legalEntity"><p id="legalEntity-error" hidden></p>
      <input id="itemNumber" name="itemNumber"><p id="itemNumber-error" hidden></p>
      <input id="serialNumber" name="serialNumber"><p id="serialNumber-error" hidden></p>
      <input id="batchNumber" name="batchNumber"><p id="batchNumber-error" hidden></p>
      <textarea id="description" name="description" maxlength="4000"></textarea><span data-count-for="description"></span><p id="description-error" hidden></p>
      <select id="perceivedSeverity" name="perceivedSeverity"><option value=""></option><option value="Major">Major</option></select><p id="perceivedSeverity-error" hidden></p>
      <textarea id="customerImpact" name="customerImpact" maxlength="2000"></textarea><span data-count-for="customerImpact"></span><p id="customerImpact-error" hidden></p>
      <input id="consentAccepted" name="consentAccepted" type="checkbox"><p id="consentAccepted-error" hidden></p>
      <button id="submit-button" type="submit"><span class="button-label">Submit</span><span class="button-pending" hidden>Pending</span></button>
      <p id="form-status"></p>
    </form>
    <section id="success-panel" hidden tabindex="-1"><strong id="complaint-reference"></strong><p id="accepted-time"></p><p id="success-correlation"></p></section>
  `;
}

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
  document.body.innerHTML = fixture();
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
});
