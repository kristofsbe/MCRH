import { type Localizer } from "./localization";
import {
  type ClosureReason,
  type ClosureViewModel,
  type ReadinessState,
  type ReasonGroups,
} from "./model";

/** Why the last explicit refresh failed. The view keeps showing the model it has. */
export type RefreshError = "error" | "permission";

export interface ViewOptions {
  busy: boolean;
  canRefresh: boolean;
  offline: boolean;
  refreshError?: RefreshError;
}

const STATE_PRESENTATION: Record<
  ReadinessState,
  { descriptionKey: string; icon: string; titleKey: string }
> = {
  blocked: {
    descriptionKey: "State_Blocked_Description",
    icon: "!",
    titleKey: "State_Blocked_Title",
  },
  empty: { descriptionKey: "State_Empty_Description", icon: "—", titleKey: "State_Empty_Title" },
  error: { descriptionKey: "State_Error_Description", icon: "×", titleKey: "State_Error_Title" },
  permission: {
    descriptionKey: "State_Permission_Description",
    icon: "⊘",
    titleKey: "State_Permission_Title",
  },
  ready: { descriptionKey: "State_Ready_Description", icon: "✓", titleKey: "State_Ready_Title" },
  unknown: {
    descriptionKey: "State_Unknown_Description",
    icon: "?",
    titleKey: "State_Unknown_Title",
  },
  warning: {
    descriptionKey: "State_Warning_Description",
    icon: "△",
    titleKey: "State_Warning_Title",
  },
};

const REFRESH_ERROR_KEYS: Record<RefreshError, string> = {
  error: "RefreshError_Failed",
  permission: "RefreshError_Permission",
};

let instanceCounter = 0;

/**
 * Builds the card once and updates it in place. The platform calls updateView
 * on every form change, so rebuilding would close the reasons panel, drop focus
 * from the button and re-announce the live regions.
 */
export class ClosureReadinessView {
  private readonly section: HTMLElement;
  private readonly icon: HTMLElement;
  private readonly title: HTMLElement;
  private readonly description: HTMLElement;
  private readonly data: HTMLElement;
  private readonly blockerValue: HTMLElement;
  private readonly blockerLabel: HTMLElement;
  private readonly warningValue: HTMLElement;
  private readonly warningLabel: HTMLElement;
  private readonly timestamp: HTMLElement;
  private readonly reasons: HTMLDetailsElement;
  private readonly version: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly offlineNote: HTMLElement;
  private readonly refresh: HTMLButtonElement;
  private renderedReasons?: ReasonGroups | null;

  public constructor(
    private readonly container: HTMLDivElement,
    private readonly localizer: Localizer,
    private readonly formatDateTime: (value: Date) => string,
    onRefresh: () => void,
  ) {
    instanceCounter += 1;
    const titleId = `mcrh-closure-readiness-${instanceCounter}-title`;

    this.section = element("section", "mcrh-closure-card");
    this.section.setAttribute("role", "region");
    this.section.setAttribute("aria-labelledby", titleId);

    const headingRow = element("div", "mcrh-closure-heading");
    this.icon = element("span", "mcrh-closure-icon");
    this.icon.setAttribute("aria-hidden", "true");
    // Announces a new readiness state after a refresh.
    const headingText = element("div", "mcrh-closure-heading__text");
    headingText.setAttribute("aria-live", "polite");
    headingText.setAttribute("aria-atomic", "true");
    this.title = element("h3", "mcrh-closure-title");
    this.title.id = titleId;
    this.description = element("p", "mcrh-closure-description");
    headingText.append(this.title, this.description);
    headingRow.append(this.icon, headingText);

    this.data = element("div", "mcrh-closure-data");
    const counts = element("dl", "mcrh-closure-counts");
    counts.setAttribute("aria-label", localizer.get("Counts_AriaLabel"));
    [this.blockerValue, this.blockerLabel] = appendCount(counts, "mcrh-closure-count--blockers");
    [this.warningValue, this.warningLabel] = appendCount(counts, "mcrh-closure-count--warnings");
    this.timestamp = element("p", "mcrh-closure-timestamp");
    this.reasons = element("details", "mcrh-closure-reasons");
    this.version = element("p", "mcrh-closure-version");
    this.data.append(counts, this.timestamp, this.reasons, this.version);

    // Stays in the DOM so a screen reader announces the text when it appears.
    this.banner = element("p", "mcrh-closure-banner");
    this.banner.setAttribute("role", "alert");

    const actions = element("div", "mcrh-closure-actions");
    this.refresh = element("button", "mcrh-closure-refresh");
    this.refresh.type = "button";
    this.refresh.addEventListener("click", onRefresh);
    this.offlineNote = element("p", "mcrh-closure-offline", localizer.get("Refresh_Offline"));
    actions.append(this.refresh, this.offlineNote);

    this.section.append(headingRow, this.data, this.banner, actions);
    container.classList.add("mcrh-closure-host");
    container.replaceChildren(this.section);
  }

  public render(model: ClosureViewModel, options: ViewOptions): void {
    const presentation = STATE_PRESENTATION[model.state];
    this.section.dataset.state = model.state;
    this.section.setAttribute("aria-busy", String(options.busy));
    setText(this.icon, presentation.icon);
    this.icon.classList.toggle("mcrh-closure-icon--loading", options.busy);
    setText(this.title, this.localizer.get(presentation.titleKey));
    setText(this.description, this.localizer.get(presentation.descriptionKey));

    this.data.hidden = isNonDataState(model.state);
    if (!this.data.hidden) {
      this.renderData(model);
    }

    setText(
      this.banner,
      options.refreshError === undefined
        ? ""
        : this.localizer.get(REFRESH_ERROR_KEYS[options.refreshError]),
    );

    setText(this.refresh, this.localizer.get(options.busy ? "Refresh_Loading" : "Refresh_Button"));
    this.refresh.disabled = !options.canRefresh || options.busy || options.offline;
    this.offlineNote.hidden = !options.offline;
  }

  public destroy(): void {
    this.container.replaceChildren();
    this.container.classList.remove("mcrh-closure-host");
  }

  private renderData(model: ClosureViewModel): void {
    setText(this.blockerValue, String(model.blockerCount));
    setText(
      this.blockerLabel,
      this.localizer.get(
        model.blockerCount === 1 ? "BlockerCount_Singular" : "BlockerCount_Plural",
      ),
    );
    setText(this.warningValue, String(model.warningCount));
    setText(
      this.warningLabel,
      this.localizer.get(
        model.warningCount === 1 ? "WarningCount_Singular" : "WarningCount_Plural",
      ),
    );
    this.renderTimestamp(model.evaluatedAt);

    this.reasons.hidden =
      model.reasons === undefined && model.blockerCount === 0 && model.warningCount === 0;
    // Rebuild the reason list only when the reasons change; the details
    // element itself, and with it the open state, is kept.
    const reasons = model.reasons ?? null;
    if (reasons !== this.renderedReasons) {
      this.renderedReasons = reasons;
      this.renderReasons(reasons);
    }

    this.version.hidden = model.evaluationVersion === undefined;
    setText(
      this.version,
      model.evaluationVersion === undefined
        ? ""
        : this.localizer.format("EvaluationVersion_Label", model.evaluationVersion),
    );
  }

  private renderTimestamp(evaluatedAt: Date | null): void {
    const label = `${this.localizer.get("EvaluatedAt_Label")} `;
    if (evaluatedAt === null) {
      this.timestamp.replaceChildren(label, this.localizer.get("EvaluatedAt_Empty"));
      return;
    }

    const iso = evaluatedAt.toISOString();
    if (this.timestamp.querySelector("time")?.dateTime === iso) {
      return;
    }
    const time = element("time", "", this.formatDateTime(evaluatedAt));
    time.dateTime = iso;
    this.timestamp.replaceChildren(label, time);
  }

  private renderReasons(reasons: ReasonGroups | null): void {
    const summary = element(
      "summary",
      "mcrh-closure-reasons__summary",
      this.localizer.get("Reasons_Summary"),
    );

    if (reasons === null) {
      this.reasons.replaceChildren(
        summary,
        element("p", "mcrh-closure-reasons__empty", this.localizer.get("Reasons_CachedOnly")),
      );
      return;
    }

    const content = element("div", "mcrh-closure-reasons__content");
    content.append(
      this.renderReasonGroup("Blockers_Heading", reasons.blockers, "NoBlockers"),
      this.renderReasonGroup("Warnings_Heading", reasons.warnings, "NoWarnings"),
    );
    this.reasons.replaceChildren(summary, content);
  }

  private renderReasonGroup(
    headingKey: string,
    reasons: ClosureReason[],
    emptyKey: string,
  ): HTMLElement {
    const section = element("section", "mcrh-closure-reason-group");
    section.append(
      element("h4", "mcrh-closure-reason-group__title", this.localizer.get(headingKey)),
    );

    if (reasons.length === 0) {
      section.append(element("p", "mcrh-closure-reasons__empty", this.localizer.get(emptyKey)));
      return section;
    }

    const list = element("ul", "mcrh-closure-reason-list");
    for (const reason of reasons) {
      const item = element("li", "mcrh-closure-reason-list__item");
      item.append(element("span", "mcrh-closure-reason-code", reason.code), " — ", reason.message);
      list.append(item);
    }
    section.append(list);
    return section;
  }
}

function appendCount(list: HTMLElement, className: string): [HTMLElement, HTMLElement] {
  const wrapper = element("div", `mcrh-closure-count ${className}`);
  const value = element("dd", "mcrh-closure-count__value");
  const label = element("dt", "mcrh-closure-count__label");
  wrapper.append(value, label);
  list.append(wrapper);
  return [value, label];
}

// Live regions announce every text change, so only write when the text differs.
function setText(target: HTMLElement, text: string): void {
  if (target.textContent !== text) {
    target.textContent = text;
  }
}

function element<K extends keyof HTMLElementTagNameMap>(
  tagName: K,
  className = "",
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tagName);
  if (className !== "") {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function isNonDataState(state: ReadinessState): boolean {
  return state === "empty" || state === "error" || state === "permission";
}
