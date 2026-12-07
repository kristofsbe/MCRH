import { type Localizer } from "./localization";
import {
  type ClosureReason,
  type ClosureViewModel,
  type ReadinessState,
  type ReasonGroups,
} from "./model";

export interface ViewOptions {
  disabled: boolean;
  offline: boolean;
  onRefresh: () => void;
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
  loading: {
    descriptionKey: "State_Loading_Description",
    icon: "…",
    titleKey: "State_Loading_Title",
  },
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

let instanceCounter = 0;

export class ClosureReadinessView {
  private readonly container: HTMLDivElement;
  private readonly localizer: Localizer;
  private readonly instanceId: string;

  public constructor(container: HTMLDivElement, localizer: Localizer) {
    this.container = container;
    this.localizer = localizer;
    instanceCounter += 1;
    this.instanceId = `mcrh-closure-readiness-${instanceCounter}`;
    this.container.classList.add("mcrh-closure-host");
  }

  public render(model: ClosureViewModel, options: ViewOptions): void {
    const presentation = STATE_PRESENTATION[model.state];
    const section = element("section", "mcrh-closure-card");
    section.dataset.state = model.state;
    section.setAttribute("aria-labelledby", `${this.instanceId}-title`);
    section.setAttribute("aria-live", "polite");
    section.setAttribute("aria-busy", String(model.state === "loading"));

    if (model.state === "error" || model.state === "permission") {
      section.setAttribute("role", "alert");
    } else {
      section.setAttribute("role", "region");
    }

    const headingRow = element("div", "mcrh-closure-heading");
    const icon = element("span", "mcrh-closure-icon", presentation.icon);
    icon.setAttribute("aria-hidden", "true");
    if (model.state === "loading") {
      icon.classList.add("mcrh-closure-icon--loading");
    }
    headingRow.append(icon);

    const headingText = element("div", "mcrh-closure-heading__text");
    const title = element("h3", "mcrh-closure-title", this.localizer.get(presentation.titleKey));
    title.id = `${this.instanceId}-title`;
    const descriptionKey =
      options.offline && model.state === "error"
        ? "State_Offline_Description"
        : presentation.descriptionKey;
    const description = element(
      "p",
      "mcrh-closure-description",
      this.localizer.get(descriptionKey),
    );
    headingText.append(title, description);
    headingRow.append(headingText);
    section.append(headingRow);

    if (!isNonDataState(model.state)) {
      section.append(this.renderCounts(model));
      section.append(this.renderTimestamp(model.evaluatedAt));

      if (model.reasons !== undefined || model.blockerCount > 0 || model.warningCount > 0) {
        section.append(this.renderReasons(model.reasons));
      }

      if (model.evaluationVersion !== undefined) {
        section.append(
          element(
            "p",
            "mcrh-closure-version",
            this.localizer.format("EvaluationVersion_Label", model.evaluationVersion),
          ),
        );
      }
    }

    const actions = element("div", "mcrh-closure-actions");
    const refresh = element(
      "button",
      "mcrh-closure-refresh",
      this.localizer.get(model.state === "loading" ? "Refresh_Loading" : "Refresh_Button"),
    );
    refresh.type = "button";
    refresh.disabled = options.disabled || options.offline || model.state === "loading";
    refresh.addEventListener("click", options.onRefresh);
    actions.append(refresh);
    section.append(actions);

    this.container.replaceChildren(section);
  }

  public destroy(): void {
    this.container.replaceChildren();
    this.container.classList.remove("mcrh-closure-host");
  }

  private renderCounts(model: ClosureViewModel): HTMLElement {
    const list = element("dl", "mcrh-closure-counts");
    list.setAttribute("aria-label", this.localizer.get("Counts_AriaLabel"));
    list.append(
      this.renderCount("mcrh-closure-count--blockers", model.blockerCount, "Blocker"),
      this.renderCount("mcrh-closure-count--warnings", model.warningCount, "Warning"),
    );
    return list;
  }

  private renderCount(
    className: string,
    count: number,
    keyPrefix: "Blocker" | "Warning",
  ): HTMLElement {
    const wrapper = element("div", `mcrh-closure-count ${className}`);
    const value = element("dd", "mcrh-closure-count__value", String(count));
    const labelKey = count === 1 ? `${keyPrefix}Count_Singular` : `${keyPrefix}Count_Plural`;
    const label = element("dt", "mcrh-closure-count__label", this.localizer.get(labelKey));
    wrapper.append(value, label);
    return wrapper;
  }

  private renderTimestamp(evaluatedAt: Date | null): HTMLElement {
    const row = element("p", "mcrh-closure-timestamp");
    row.append(`${this.localizer.get("EvaluatedAt_Label")} `);

    if (evaluatedAt === null) {
      row.append(this.localizer.get("EvaluatedAt_Empty"));
      return row;
    }

    const time = element("time", "", formatDateTime(evaluatedAt));
    time.dateTime = evaluatedAt.toISOString();
    row.append(time);
    return row;
  }

  private renderReasons(reasons: ReasonGroups | undefined): HTMLElement {
    const details = element("details", "mcrh-closure-reasons");
    const summary = element(
      "summary",
      "mcrh-closure-reasons__summary",
      this.localizer.get("Reasons_Summary"),
    );
    details.append(summary);

    if (reasons === undefined) {
      details.append(
        element("p", "mcrh-closure-reasons__empty", this.localizer.get("Reasons_CachedOnly")),
      );
      return details;
    }

    const content = element("div", "mcrh-closure-reasons__content");
    content.append(
      this.renderReasonGroup("Blockers_Heading", reasons.blockers, "NoBlockers"),
      this.renderReasonGroup("Warnings_Heading", reasons.warnings, "NoWarnings"),
    );
    details.append(content);
    return details;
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
      if (reason.code !== undefined) {
        item.append(element("span", "mcrh-closure-reason-code", reason.code), " — ");
      }
      item.append(reason.message);
      list.append(item);
    }
    section.append(list);
    return section;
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

function formatDateTime(value: Date): string {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(value);
}

function isNonDataState(state: ReadinessState): boolean {
  return state === "empty" || state === "error" || state === "loading" || state === "permission";
}
