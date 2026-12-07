import {
  complaintRequestFields,
  perceivedSeverities,
  type PublicComplaintRequest,
} from "./contracts";

export type ComplaintField = (typeof complaintRequestFields)[number];
/** `form` holds problems that belong to the request as a whole, not one field. */
export type ValidationErrors = Partial<Record<ComplaintField | "form", string>>;

export interface ValidationResult {
  payload: PublicComplaintRequest | null;
  errors: ValidationErrors;
}

/**
 * Length limits of the public complaint, aligned with the Dataverse columns
 * (integration/openapi.json mirrors them). Lengths are UTF-16 code units, the
 * same as `string.Length` in the Functions host, counted after trimming.
 */
export const fieldLimits = {
  reporterName: { min: 1, max: 100 },
  reporterEmail: { max: 100 },
  company: { max: 100 },
  itemNumber: { min: 1, max: 50 },
  serialNumber: { max: 50 },
  batchNumber: { max: 50 },
  description: { min: 10, max: 2000 },
  customerImpact: { max: 2000 },
  sourcePage: { min: 1, max: 100 },
} as const satisfies Partial<
  Record<ComplaintField, { min?: number; max: number }>
>;

export const legalEntityPattern = /^[A-Z0-9]{2,8}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readString(
  record: Record<string, unknown>,
  key: ComplaintField,
): string {
  return typeof record[key] === "string" ? record[key].trim() : "";
}

function tooLong(value: string, field: keyof typeof fieldLimits): boolean {
  return value.length > fieldLimits[field].max;
}

function maxMessage(field: keyof typeof fieldLimits): string {
  return `Use ${fieldLimits[field].max.toLocaleString("en")} characters or fewer.`;
}

export function validateComplaint(input: unknown): ValidationResult {
  const errors: ValidationErrors = {};
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return {
      payload: null,
      errors: { form: "Enter the complaint details." },
    };
  }

  const record = input as Record<string, unknown>;
  const extraField = Object.keys(record).find(
    (key) => !complaintRequestFields.includes(key as ComplaintField),
  );
  if (extraField) {
    return {
      payload: null,
      errors: { form: "Remove unsupported complaint data." },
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
  else if (tooLong(reporterName, "reporterName"))
    errors.reporterName = maxMessage("reporterName");

  if (!reporterEmail) errors.reporterEmail = "Enter your email address.";
  else if (tooLong(reporterEmail, "reporterEmail"))
    errors.reporterEmail = maxMessage("reporterEmail");
  else if (!emailPattern.test(reporterEmail))
    errors.reporterEmail =
      "Enter an email address in the format name@example.com.";

  if (tooLong(company, "company")) errors.company = maxMessage("company");
  if (!legalEntityPattern.test(legalEntity))
    errors.legalEntity = "Enter 2 to 8 uppercase letters or numbers.";
  if (!itemNumber) errors.itemNumber = "Enter the product or item number.";
  else if (tooLong(itemNumber, "itemNumber"))
    errors.itemNumber = maxMessage("itemNumber");
  if (tooLong(serialNumber, "serialNumber"))
    errors.serialNumber = maxMessage("serialNumber");
  if (tooLong(batchNumber, "batchNumber"))
    errors.batchNumber = maxMessage("batchNumber");
  if (description.length < fieldLimits.description.min)
    errors.description = `Describe the issue using at least ${fieldLimits.description.min} characters.`;
  else if (tooLong(description, "description"))
    errors.description = maxMessage("description");
  if (
    !perceivedSeverities.includes(
      perceivedSeverity as (typeof perceivedSeverities)[number],
    )
  )
    errors.perceivedSeverity = "Choose how serious the issue appears.";
  if (tooLong(customerImpact, "customerImpact"))
    errors.customerImpact = maxMessage("customerImpact");
  if (record.consentAccepted !== true)
    errors.consentAccepted =
      "Confirm that we may use these details to respond.";
  if (!sourcePage || tooLong(sourcePage, "sourcePage"))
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
