# Screenshots

All data is synthetic. Each image is 1600×1000 and light theme, with the browser chrome and the
Power Apps header bar (user avatar) cropped off.

| File | What it shows |
|---|---|
| [Complaint Form](complaint-form.png) | Quality Complaint `QC-20261207-B7556C6E` (Critical, ClosureReview), Closure tab. The Closure Readiness control after Refresh: blocked, 4 blockers, 0 warnings, reasons expanded, evaluation version 1.1.0. The cached Blocker Count, Warning Count and Closure Evaluated At fields are hidden. |
| [Closure Refused](closure-refused.png) | The same complaint after setting Lifecycle to Closed and saving: the PreValidation plug-in refuses with the four blocking conditions. |
| [Batch Impact](batch-impact.png) | The Batch Cluster Complaints view with the Batch Impact control on desktop, sorted by risk. Two of the ten complaints are Critical, both open. BATCH-260421 is counted separately for BE01 (3) and NL01 (2), and each batch bar shows its risk mix. |
| [Investigation Tasks](investigation-tasks.png) | Investigation `QC-20261207-B7556C6E-INV`, Tasks and Actions tab: the three mandatory tasks (containment, traceability, root cause) the PostOperation plug-in created, with type, status and due time, and the empty Corrective Actions subgrid. The owner name is blanked out in the header and the Owner column. |
| [Canvas App](canvas-app.png) | MCRH Mobile Quality Capture (canvas app) listing the complaints, with the first one selected. |
| [Traceability App](traceability-app.png) | MCRH Traceability Workbench (code app, the build published in July) with the synthetic fixture set. |

## Capture history

`complaint-form.png`, `batch-impact.png` and `investigation-tasks.png` were retaken on 2026-12-08
in the Power Platform Developer environment, after importing the `MCRHCore` artifact from CI run
47946775966 (commit `6b350ae`) and publishing all customizations. For that import the Batch Impact
control version was raised from 1.0.1 to 1.0.2 in a local copy of the artifact: the environment
already had 1.0.1 from the previous import, and Dataverse kept the old bundle while the version
stayed the same. The repository now ships Batch Impact 1.0.2. The other images are from the first import on the same day (CI run 47940203370,
commit `e8eb40b`).
