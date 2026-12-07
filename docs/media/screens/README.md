# Screenshots

Taken on 2026-12-08 in the Power Platform Developer environment, after importing the
`MCRHCore` artifact from CI run 47940203370 (commit `e8eb40b`). Both PCF control versions were
raised from 1.0.0 to 1.0.1 for that import, because Dataverse kept the old Closure Readiness
manifest otherwise. All data is synthetic. Each image is 1600×1000 and light theme, with the
browser chrome and the Power Apps header bar (user avatar) cropped off.

| File | What it shows |
|---|---|
| `complaint-form.png` | Quality Complaint `QC-20261207-B7556C6E` (Critical, ClosureReview), Closure tab. The Closure Readiness control after Refresh: blocked, 4 blockers, reasons expanded, evaluation version 1.1.0. |
| `closure-refused.png` | The same complaint after setting Lifecycle to Closed and saving: the PreValidation plug-in refuses with the four blocking conditions. |
| `batch-impact.png` | The Batch Cluster Complaints view with the Batch Impact control on desktop. BATCH-260421 is counted separately for BE01 (3) and NL01 (2). The Critical tiles show 0 and the risk bars are empty: this is a defect in the control's choice-value handling, not a lack of critical complaints. |
| `investigation-tasks.png` | Investigation `QC-20261207-B7556C6E-INV` with the three mandatory tasks (containment, root cause, traceability) the PostOperation plug-in created. The investigation and task forms and views are still the default ones, so only name and created-on are shown. |
| `canvas-app.png` | MCRH Mobile Quality Capture (canvas app) listing the complaints, with the first one selected. |
| `traceability-app.png` | MCRH Traceability Workbench (code app, the build published in July) with the synthetic fixture set. |
