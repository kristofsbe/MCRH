import { type IInputs } from "../ClosureReadiness/generated/ManifestTypes";
import { CLOSURE_READINESS_VALUES } from "../ClosureReadiness/model";

export const COMPLAINT_ID = "11111111-1111-4111-8111-111111111111";

export function createInputs(): IInputs {
  return {
    blockerCount: numberProperty(2),
    closureEvaluatedAt: dateProperty(new Date("2026-07-13T20:30:00Z")),
    closureReadiness: optionSetProperty(CLOSURE_READINESS_VALUES.blocked),
    warningCount: numberProperty(1),
  };
}

export function createContext(overrides?: {
  disabled?: boolean;
  entityId?: string | null;
  inputs?: IInputs;
  offline?: boolean;
}): ComponentFramework.Context<IInputs> {
  return {
    client: {
      getClient: () => "Web",
      getFormFactor: () => 1,
      isOffline: () => overrides?.offline ?? false,
    },
    formatting: {
      formatTime: (value: Date, behavior: number) => `formatted:${behavior}:${value.toISOString()}`,
    },
    mode: {
      allocatedHeight: 300,
      allocatedWidth: 500,
      contextInfo: {
        entityId:
          overrides?.entityId === undefined
            ? `{${COMPLAINT_ID.toUpperCase()}}`
            : overrides.entityId,
        entityTypeName: "mcrh_qualitycomplaint",
      },
      isControlDisabled: overrides?.disabled ?? false,
      isVisible: true,
      label: "Closure Readiness",
      setControlState: () => true,
      setFullScreen: () => undefined,
      trackContainerResize: () => undefined,
    },
    parameters: overrides?.inputs ?? createInputs(),
    resources: {
      getResource: () => undefined,
      getString: (key: string) => key,
    },
    updatedProperties: [],
  } as unknown as ComponentFramework.Context<IInputs>;
}

function baseProperty<T>(raw: T): ComponentFramework.PropertyTypes.Property & { raw: T } {
  return {
    error: false,
    errorMessage: "",
    formatted: undefined,
    raw,
    security: { editable: false, readable: true, secured: false },
    type: "mock",
  };
}

function dateProperty(value: Date | null): ComponentFramework.PropertyTypes.DateTimeProperty {
  return baseProperty(value) as ComponentFramework.PropertyTypes.DateTimeProperty;
}

function numberProperty(
  value: number | null,
): ComponentFramework.PropertyTypes.WholeNumberProperty {
  return baseProperty(value) as ComponentFramework.PropertyTypes.WholeNumberProperty;
}

function optionSetProperty(
  value: number | null,
): ComponentFramework.PropertyTypes.OptionSetProperty {
  return baseProperty(value) as ComponentFramework.PropertyTypes.OptionSetProperty;
}
