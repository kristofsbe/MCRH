import {
  LIFECYCLE_VALUES,
  RISK_VALUES,
  type ComplaintRow,
  type RiskName,
} from "../../BatchImpactExplorer/domain";

const batches = [
  "BATCH-260421",
  "BATCH-260510",
  "BATCH-260601",
  "BATCH-260602",
  "BATCH-260603",
  "BATCH-260604",
  "BATCH-260605",
  "BATCH-260606",
  "BATCH-260607",
  "BATCH-260608",
];

const products = [
  ["PUMP-MX400", "MX400 Industrial Pump"],
  ["VALVE-V100", "V100 Control Valve"],
  ["SENSOR-S200", "S200 Pressure Sensor"],
  ["MOTOR-M300", "M300 Drive Motor"],
  ["FILTER-F500", "F500 Process Filter"],
] as const;

const openLifecycles = [
  "Draft",
  "Reported",
  "Triage",
  "Investigation",
  "CorrectiveAction",
  "CustomerResolution",
  "ClosureReview",
] as const;

const riskByRemainder: RiskName[] = [
  "Critical",
  "High",
  "High",
  "Medium",
  "Medium",
  "Medium",
  "Low",
  "Low",
  "Low",
  "Low",
];

const namedReferences = new Map<number, string>([
  [0, "QC-DEMO-CRITICAL"],
  [1, "QC-DEMO-READY"],
  [3, "QC-DEMO-THROTTLE"],
  [4, "QC-DEMO-DUPLICATE"],
  [20, "QC-DEMO-BATCH"],
]);

export const SYNTHETIC_COMPLAINTS_100: ComplaintRow[] = Array.from(
  { length: 100 },
  (_, index) => createComplaint(index),
);

function createComplaint(index: number): ComplaintRow {
  const batchIndex = index % batches.length;
  const product = products[batchIndex % products.length]!;
  const risk = riskByRemainder[index % riskByRemainder.length]!;
  const lifecycle =
    index < 12
      ? "Closed"
      : index < 20
        ? "Cancelled"
        : openLifecycles[(index - 20) % openLifecycles.length]!;
  const investigationValue = 100000000 + (index % 4);
  const qualityValue = 100000000 + (batchIndex % 4);

  return {
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    reference:
      namedReferences.get(index) ??
      `QC-SYNTH-${String(index + 1).padStart(4, "0")}`,
    legalEntity: batchIndex % 2 === 0 ? "NL01" : "BE01",
    itemNumber: product[0],
    productName: product[1],
    batchNumber: batches[batchIndex]!,
    batchQualityStatus: {
      value: qualityValue,
      label: ["Available", "On hold", "Investigation required", "Released"][
        batchIndex % 4
      ]!,
    },
    risk: { value: RISK_VALUES[risk], label: risk },
    lifecycle: { value: LIFECYCLE_VALUES[lifecycle], label: lifecycle },
    customerImpact: `Synthetic impact scenario ${(index % 12) + 1}; no real customer data.`,
    investigationStatus: {
      value: investigationValue,
      label: ["Not started", "In progress", "Completed", "Cancelled"][
        index % 4
      ]!,
    },
  };
}
