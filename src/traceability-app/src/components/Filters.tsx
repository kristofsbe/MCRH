import {
  integrationChoices,
  lifecycleChoices,
  riskChoices,
  type ComplaintLifecycle,
  type IntegrationState,
  type RiskLevel,
} from "../contracts";

export interface FilterValues {
  query: string;
  risk: RiskLevel | "All";
  lifecycle: ComplaintLifecycle | "All";
  integration: IntegrationState | "All";
}

interface FiltersProps {
  values: FilterValues;
  onChange: (values: FilterValues) => void;
  onReset: () => void;
}

export function Filters({ values, onChange, onReset }: FiltersProps) {
  const hasFilters = Object.values(values).some(
    (value) => value !== "" && value !== "All",
  );

  return (
    <form
      className="filters"
      role="search"
      onSubmit={(event) => event.preventDefault()}
    >
      <div className="field field--search">
        <label htmlFor="complaint-search">Search complaints</label>
        <input
          id="complaint-search"
          type="search"
          value={values.query}
          placeholder="Reference, item, batch, serial"
          onChange={(event) =>
            onChange({ ...values, query: event.currentTarget.value })
          }
        />
      </div>
      <div className="field">
        <label htmlFor="risk-filter">Risk</label>
        <select
          id="risk-filter"
          value={values.risk}
          onChange={(event) =>
            onChange({
              ...values,
              risk: event.currentTarget.value as FilterValues["risk"],
            })
          }
        >
          <option value="All">All risks</option>
          {Object.keys(riskChoices).map((risk) => (
            <option key={risk} value={risk}>
              {risk}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="lifecycle-filter">Lifecycle</label>
        <select
          id="lifecycle-filter"
          value={values.lifecycle}
          onChange={(event) =>
            onChange({
              ...values,
              lifecycle: event.currentTarget.value as FilterValues["lifecycle"],
            })
          }
        >
          <option value="All">All stages</option>
          {Object.keys(lifecycleChoices).map((lifecycle) => (
            <option key={lifecycle} value={lifecycle}>
              {lifecycle}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="integration-filter">Integration</label>
        <select
          id="integration-filter"
          value={values.integration}
          onChange={(event) =>
            onChange({
              ...values,
              integration: event.currentTarget
                .value as FilterValues["integration"],
            })
          }
        >
          <option value="All">All states</option>
          {Object.keys(integrationChoices).map((state) => (
            <option key={state} value={state}>
              {state}
            </option>
          ))}
        </select>
      </div>
      <button
        type="button"
        className="button button--quiet filter-reset"
        onClick={onReset}
        disabled={!hasFilters}
      >
        Clear filters
      </button>
    </form>
  );
}
