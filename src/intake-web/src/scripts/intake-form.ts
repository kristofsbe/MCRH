import type { PublicComplaintRequest } from "../lib/contracts";
import { clearIdempotencyKey, getIdempotencyKey } from "../lib/idempotency";
import { submitComplaint, type SubmissionResult } from "../lib/intake-client";
import {
  fieldLimits,
  validateComplaint,
  type ValidationErrors,
} from "../lib/validation";

type Submitter = typeof submitComplaint;

function requiredElement<T extends Element>(
  root: ParentNode,
  selector: string,
): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`Missing intake form element: ${selector}`);
  return element;
}

function formCandidate(form: HTMLFormElement): Record<string, unknown> {
  const data = new FormData(form);
  return {
    reporterName: data.get("reporterName"),
    reporterEmail: data.get("reporterEmail"),
    company: data.get("company"),
    legalEntity: data.get("legalEntity"),
    itemNumber: data.get("itemNumber"),
    serialNumber: data.get("serialNumber"),
    batchNumber: data.get("batchNumber"),
    description: data.get("description"),
    perceivedSeverity: data.get("perceivedSeverity"),
    customerImpact: data.get("customerImpact"),
    consentAccepted: data.get("consentAccepted") === "on",
    sourcePage:
      window.location.pathname.slice(0, fieldLimits.sourcePage.max) || "/",
  };
}

function describeAcceptedTime(value: string): string {
  const date = new Date(value);
  return `Accepted ${new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date)} UTC`;
}

export function initIntakeForm(
  root: ParentNode = document,
  submitter: Submitter = submitComplaint,
): void {
  const form = requiredElement<HTMLFormElement>(root, "#intake-form");
  if (form.dataset.initialized === "true") return;
  form.dataset.initialized = "true";

  const errorSummary = requiredElement<HTMLElement>(root, "#error-summary");
  const errorSummaryList = requiredElement<HTMLUListElement>(
    root,
    "#error-summary-list",
  );
  const submissionError = requiredElement<HTMLElement>(
    root,
    "#submission-error",
  );
  const submissionErrorTitle = requiredElement<HTMLElement>(
    root,
    "#submission-error-title",
  );
  const submissionErrorMessage = requiredElement<HTMLElement>(
    root,
    "#submission-error-message",
  );
  const submissionCorrelation = requiredElement<HTMLElement>(
    root,
    "#submission-correlation",
  );
  const retryButton = requiredElement<HTMLButtonElement>(root, "#retry-button");
  const submitButton = requiredElement<HTMLButtonElement>(
    root,
    "#submit-button",
  );
  const buttonLabel = requiredElement<HTMLElement>(root, ".button-label");
  const buttonPending = requiredElement<HTMLElement>(root, ".button-pending");
  const formStatus = requiredElement<HTMLElement>(root, "#form-status");
  const successPanel = requiredElement<HTMLElement>(root, "#success-panel");
  const complaintReference = requiredElement<HTMLElement>(
    root,
    "#complaint-reference",
  );
  const acceptedTime = requiredElement<HTMLElement>(root, "#accepted-time");
  const successCorrelation = requiredElement<HTMLElement>(
    root,
    "#success-correlation",
  );

  let pending = false;
  // True while a throttling Retry-After countdown runs; Submit stays disabled.
  let coolingDown = false;
  let countdown: ReturnType<typeof setInterval> | undefined;

  const clearFieldError = (field: string): void => {
    const input = form.elements.namedItem(field);
    const message = root.querySelector<HTMLElement>(`#${field}-error`);
    if (!(input instanceof HTMLElement) || !message) return;
    input.removeAttribute("aria-invalid");
    const describedBy = input
      .getAttribute("aria-describedby")
      ?.split(" ")
      .filter((id) => id && id !== `${field}-error`)
      .join(" ");
    if (describedBy) input.setAttribute("aria-describedby", describedBy);
    else input.removeAttribute("aria-describedby");
    message.hidden = true;
    message.textContent = "";
  };

  const clearValidation = (): void => {
    errorSummary.hidden = true;
    errorSummaryList.replaceChildren();
    for (const element of Array.from(form.elements)) {
      if (
        element instanceof HTMLElement &&
        "name" in element &&
        typeof element.name === "string"
      ) {
        clearFieldError(element.name);
      }
    }
  };

  const showValidation = (errors: ValidationErrors): void => {
    clearValidation();
    for (const [field, message] of Object.entries(errors)) {
      const item = document.createElement("li");
      const input = form.elements.namedItem(field);
      if (field === "form" || field === "sourcePage") {
        // Not tied to a visible field: list it without a link.
        item.textContent = message;
        errorSummaryList.append(item);
        continue;
      }
      const fieldMessage = root.querySelector<HTMLElement>(`#${field}-error`);
      if (!(input instanceof HTMLElement) || !fieldMessage) continue;
      input.setAttribute("aria-invalid", "true");
      const existing = input.getAttribute("aria-describedby") || "";
      input.setAttribute(
        "aria-describedby",
        `${existing} ${field}-error`.trim(),
      );
      fieldMessage.textContent = message;
      fieldMessage.hidden = false;
      const link = document.createElement("a");
      link.href = `#${field}`;
      link.textContent = message;
      item.append(link);
      errorSummaryList.append(item);
    }
    errorSummary.hidden = false;
    errorSummary.focus();
  };

  const setPending = (value: boolean): void => {
    pending = value;
    form.setAttribute("aria-busy", String(value));
    submitButton.disabled = value || coolingDown;
    buttonLabel.hidden = value;
    buttonPending.hidden = !value;
    formStatus.textContent = value ? "Your complaint is being submitted." : "";
  };

  const endCooldown = (): void => {
    if (countdown) clearInterval(countdown);
    countdown = undefined;
    coolingDown = false;
    submitButton.disabled = pending;
  };

  const hideSubmissionError = (): void => {
    submissionError.hidden = true;
    retryButton.hidden = true;
    submissionCorrelation.hidden = true;
    endCooldown();
  };

  const showSubmissionError = (
    title: string,
    message: string,
    correlationId: string,
    retryable: boolean,
    retryAfterSeconds = 0,
  ): void => {
    hideSubmissionError();
    submissionErrorTitle.textContent = title;
    submissionErrorMessage.textContent = message;
    submissionCorrelation.textContent = `Support correlation: ${correlationId}`;
    submissionCorrelation.hidden = !correlationId;
    retryButton.hidden = !retryable;
    retryButton.disabled = retryAfterSeconds > 0;
    let remaining = Math.min(Math.ceil(retryAfterSeconds), 300);
    if (retryable && remaining > 0) {
      coolingDown = true;
      submitButton.disabled = true;
      retryButton.textContent = `Try again in ${remaining} seconds`;
      countdown = setInterval(() => {
        remaining -= 1;
        if (remaining <= 0) {
          endCooldown();
          retryButton.disabled = false;
          retryButton.textContent = "Try again";
        } else {
          retryButton.textContent = `Try again in ${remaining} seconds`;
        }
      }, 1000);
    } else {
      retryButton.textContent = "Try again";
    }
    submissionError.hidden = false;
    submissionError.focus();
  };

  const showResult = (
    result: SubmissionResult,
    payload: PublicComplaintRequest,
  ): void => {
    if (result.kind === "accepted") {
      void clearIdempotencyKey(payload);
      complaintReference.textContent = result.accepted.complaintReference;
      acceptedTime.textContent = describeAcceptedTime(
        result.accepted.acceptedAtUtc,
      );
      successCorrelation.textContent = `Support correlation: ${result.accepted.correlationId}`;
      form.hidden = true;
      hideSubmissionError();
      successPanel.hidden = false;
      successPanel.focus();
      return;
    }

    if (result.kind === "invalid-response") {
      showSubmissionError(
        "We couldn’t confirm your complaint",
        "The service returned an unexpected response. Try again safely; your original submission key will be reused.",
        result.correlationId,
        true,
      );
      return;
    }

    const { problem } = result;
    if (problem.code === "DUPLICATE" || problem.status === 409) {
      showSubmissionError(
        "This complaint was already received",
        "Please don’t submit it again. Keep the correlation below if you need to contact support.",
        problem.correlationId,
        false,
      );
    } else if (problem.code === "THROTTLED" || problem.status === 429) {
      showSubmissionError(
        "We’re receiving a high number of complaints",
        "Your details are still here. Wait briefly, then try the same submission again.",
        problem.correlationId,
        true,
        problem.retryAfterSeconds,
      );
    } else if (problem.status === 400) {
      // VALIDATION or PERMANENT_CONTRACT: sending the same details again
      // would fail the same way, so there is no retry button.
      showSubmissionError(
        "The service couldn’t validate these details",
        "Review and change the details, then submit again. No complaint reference has been created yet.",
        problem.correlationId,
        false,
      );
    } else {
      showSubmissionError(
        "We couldn’t submit your complaint",
        "Your details are still here. Try again in a moment using the same safe submission key.",
        problem.correlationId,
        true,
      );
    }
  };

  form.addEventListener("input", (event) => {
    const target = event.target;
    if (
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement
    ) {
      clearFieldError(target.name);
      if (target instanceof HTMLTextAreaElement) {
        const counter = root.querySelector<HTMLElement>(
          `[data-count-for="${target.name}"]`,
        );
        if (counter)
          counter.textContent = `${target.value.length.toLocaleString()} / ${target.maxLength.toLocaleString()}`;
      }
      if (target.name === "legalEntity")
        target.value = target.value.toUpperCase();
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (pending || coolingDown) return;
    hideSubmissionError();
    const validation = validateComplaint(formCandidate(form));
    if (!validation.payload) {
      showValidation(validation.errors);
      return;
    }

    clearValidation();
    setPending(true);
    const payload = validation.payload;
    const correlationId = crypto.randomUUID();
    try {
      const idempotencyKey = await getIdempotencyKey(payload);
      showResult(
        await submitter(payload, correlationId, idempotencyKey),
        payload,
      );
    } catch {
      showSubmissionError(
        "We couldn’t connect to the complaint service",
        "Check your connection and try again. Your details have not been cleared.",
        correlationId,
        true,
      );
    } finally {
      setPending(false);
    }
  });

  retryButton.addEventListener("click", () => form.requestSubmit());
}
