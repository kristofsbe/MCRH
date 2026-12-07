import {
  complaintRequestFields,
  perceivedSeverities,
  type PublicComplaintRequest,
} from "./contracts";

export type ComplaintField = (typeof complaintRequestFields)[number];
export type ValidationErrors = Partial<Record<ComplaintField, string>>;

export interface ValidationResult {
  payload: PublicComplaintRequest | null;
  errors: ValidationErrors;
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const legalEntityPattern = /^[A-Z0-9]{2,8}$/;

function readString(
  record: Record<string, unknown>,
  key: ComplaintField,
): string {
  return typeof record[key] === "string" ? record[key].trim() : "";
}

function tooLong(value: string, maximum: number): boolean {
  return [...value].length > maximum;
}

export function validateComplaint(input: unknown): ValidationResult {
  const errors: ValidationErrors = {};
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return {
      payload: null,
      errors: { reporterName: "Enter the complaint details." },
    };
  }

  const record = input as Record<string, unknown>;
  const extraField = Object.keys(record).find(
    (key) => !complaintRequestFields.includes(key as ComplaintField),
  );
  if (extraField) {
    return {
      payload: null,
      errors: { reporterName: "Remove unsupported complaint data." },
    };
  }

  const reporterName = readString(record, "reporterName");
  const reporterEmail = readString(record, "reporterEmail");
  const company = readString(record, "company");
  const legalEntity = readString(record, "legalEntity").toUpperCase();
  const itemNumber = readString(record, "itemNumber");
  const serialNumber = readString(record, "serialNumber");
  const batchNumber = readString(record, "batchNumber");
  const description = readString(record, "description");
  const perceivedSeverity = readString(record, "perceivedSeverity");
  const customerImpact = readString(record, "customerImpact");
  const sourcePage = readString(record, "sourcePage");

  if (!reporterName) errors.reporterName = "Enter your name.";
  else if (tooLong(reporterName, 120))
    errors.reporterName = "Use 120 characters or fewer.";

  if (!reporterEmail) errors.reporterEmail = "Enter your email address.";
  else if (tooLong(reporterEmail, 254) || !emailPattern.test(reporterEmail))
    errors.reporterEmail =
      "Enter an email address in the format name@example.com.";

  if (tooLong(company, 160)) errors.company = "Use 160 characters or fewer.";
  if (!legalEntityPattern.test(legalEntity))
    errors.legalEntity = "Enter 2 to 8 uppercase letters or numbers.";
  if (!itemNumber) errors.itemNumber = "Enter the product or item number.";
  else if (tooLong(itemNumber, 50))
    errors.itemNumber = "Use 50 characters or fewer.";
  if (tooLong(serialNumber, 50))
    errors.serialNumber = "Use 50 characters or fewer.";
  if (tooLong(batchNumber, 50))
    errors.batchNumber = "Use 50 characters or fewer.";
  if ([...description].length < 10)
    errors.description = "Describe the issue using at least 10 characters.";
  else if (tooLong(description, 4000))
    errors.description = "Use 4,000 characters or fewer.";
  if (
    !perceivedSeverities.includes(
      perceivedSeverity as (typeof perceivedSeverities)[number],
    )
  )
    errors.perceivedSeverity = "Choose how serious the issue appears.";
  if (tooLong(customerImpact, 2000))
    errors.customerImpact = "Use 2,000 characters or fewer.";
  if (record.consentAccepted !== true)
    errors.consentAccepted =
      "Confirm that we may use these details to respond.";
  if (!sourcePage || tooLong(sourcePage, 200))
    errors.sourcePage = "The source page is invalid.";

  if (Object.keys(errors).length > 0) return { payload: null, errors };

  return {
    payload: {
      reporterName,
      reporterEmail,
      ...(company ? { company } : {}),
      legalEntity,
      itemNumber,
      ...(serialNumber ? { serialNumber } : {}),
      ...(batchNumber ? { batchNumber } : {}),
      description,
      perceivedSeverity:
        perceivedSeverity as PublicComplaintRequest["perceivedSeverity"],
      ...(customerImpact ? { customerImpact } : {}),
      consentAccepted: true,
      sourcePage,
    },
    errors: {},
  };
}
