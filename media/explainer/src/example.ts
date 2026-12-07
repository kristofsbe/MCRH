/**
 * Synthetic example values. Product/batch values mirror
 * integration/simulator-fixtures/simulator-fixtures.json; the reference follows
 * the QC-yyyyMMdd-XXXXXXXX shape produced by IntakeService. Nothing here is
 * measured or taken from a real tenant.
 */
export const example = {
  reference: "QC-20260714-3F9A21C7",
  legalEntity: "BE01",
  otherLegalEntity: "NL01",
  item: "PUMP-MX400",
  batch: "BATCH-260421",
  productName: "MX400 Process Pump",
  productFamily: "Industrial Pumps",
  productionOrder: "BE-PROD-260421",
  manufacturingDate: "2026-04-21",
  batchQualityStatus: "InvestigationRequired",
  idempotencyKey: "mcrh:enrich-product-batch:7c1e…a94d",
} as const;
