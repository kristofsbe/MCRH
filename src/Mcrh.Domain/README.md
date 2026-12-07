# Mcrh.Domain

Status: `WORKING-LOCAL` (verification evidence is recorded under `docs/status/plugins/`).

This library targets `netstandard2.0` for independent consumers and `net462` when packaged with the Dataverse adapters. It is deliberately independent from Dataverse and I/O. It projects frozen contract version `1.0.0` into deterministic rules for normalization, complaint references, correlation and idempotency, risk and response due dates, lifecycle transitions, investigation levels, and closure blockers/warnings.

Implementation policy not otherwise fixed by the contracts:

- Severity maps Minor/Moderate/Major/Severe to Low/Medium/High/Critical. A non-empty customer-impact statement raises the result one level, capped at Critical.
- Response targets are 5 days, 3 days, 24 hours, and 4 hours for Low through Critical, calculated from an explicit UTC evaluation time.
- Changing severity or customer impact recalculates the risk and starts the corresponding response target from that update's UTC operation time; product/batch-only changes preserve the existing due time.
- Complaint references use `QC-yyyyMMdd-XXXXXXXX`, where the suffix is derived from the immutable pipeline operation ID.
- Warnings do not block closure; `ReadyForClosure` means no blockers, while readiness remains `Warning` until warnings are cleared.
- A missing snapshot is not described as stale. A present snapshot older than 24 hours is stale.

All time-sensitive APIs require a supplied clock value; no domain rule calls the system clock.
