# MCRHCore solution

`MCRHCore/` is the unmanaged Dataverse solution for the Manufacturing Complaint Resolution Hub,
unpacked with `pac solution unpack`. Publisher prefix `mcrh`, solution version 1.0.0.2. It was
built and deployed to a Power Platform Developer environment, exported, and unpacked here.

This copy is not identical to the export. The differences are listed under
[Changes from the export](#changes-from-the-export).

## Components

**Tables (11 custom).** Quality Complaint, Manufacturing Investigation, Investigation Task,
Corrective Action, Customer Resolution, Product Snapshot, Batch Snapshot, Integration Request,
Integration Event, Integration Failure, Technical Audit. Each has main, quick-create and card
forms and its views. Account, Contact and User are included without subcomponents because the
custom tables relate to them. 22 global choices (option sets).

Forms and views:
- Every main form shows all custom columns of its table in labelled sections, most with a header
  (status, owner and the like). The Quality Complaint form has subgrids for the complaint's
  investigations, corrective actions, customer resolutions and integration requests, events and
  failures. The Manufacturing Investigation form lists its tasks and corrective actions, the
  Integration Request form its failures, and the snapshot forms the complaints that use them.
  Investigation tasks relate only to the investigation, so the complaint form has no task subgrid.
- The system views (active, inactive, advanced find, associated, lookup, quick find) of every
  table show the columns that identify and track a row: the parent complaint or investigation,
  status, type, dates and owner. Quick find also searches the parent lookups and reference
  columns (correlation ID, item, batch and the like). Secured columns (reporter email, last
  error, technical detail) are kept out of views and quick find.
- Date and time columns use the User Local behaviour, so their labels do not say "UTC" even
  where the schema name ends in `utc`.

Alternate keys:

| Table | Key columns |
|---|---|
| Quality Complaint | `mcrh_name` (Complaint Reference); `mcrh_source` + `mcrh_idempotencykey` |
| Manufacturing Investigation | `mcrh_name` |
| Product Snapshot | `mcrh_legalentity` + `mcrh_itemnumber` |
| Batch Snapshot | `mcrh_legalentity` + `mcrh_itemnumber` + `mcrh_batchnumber` |
| Integration Request | `mcrh_idempotencykey` (`mcrh-enrich-product-batch-<sha256 hex>`, see `Mcrh.Domain.Idempotency`) |
| Integration Event | `mcrh_externaleventid` |

**Apps.**
- Quality Operations: model-driven app with the custom tables and the "MCRH Quality Operations
  Dashboard".
- MCRH Mobile Quality Capture: canvas app (`CanvasApps/*.msapp`, tablet layout) for listing,
  viewing and recording quality complaints, using the complaint, product, batch, corrective action
  and note tables.

**Plug-ins.** One plug-in package, `mcrh_Mcrh.Plugins`, built from `src/Mcrh.Plugins`. All steps
are on `mcrh_qualitycomplaint`:

| Plug-in class | Message | Stage | Mode | Filtering columns | Images (columns) |
|---|---|---|---|---|---|
| ValidateComplaintTransition | Update | PreValidation (10) | Sync | `mcrh_lifecycle` | PreImage (lifecycle, severity, customer impact) |
| EnrichComplaintCreate | Create | PreOperation (20) | Sync | | |
| EnrichComplaintUpdate | Update | PreOperation (20) | Sync | every column it normalizes (reporter name and email, company, description, customer impact, root cause category and summary, legal entity, item, batch, serial) plus severity and calculated risk | PreImage (severity, customer impact, calculated risk, legal entity, item, batch) |
| InitializeInvestigation | Create | PostOperation (40) | Sync | | PostImage (reference, risk, correlation, response due, owner) |
| PublishComplaintIntegrationRequest | Create | PostOperation (40) | Async | | PostImage (reference, correlation, integration state, legal entity, item, batch, serial) |
| PublishComplaintIntegrationRequest | Update | PostOperation (40) | Async | legal entity, item, batch, serial | PreImage (legal entity, item, batch, serial) and PostImage as above |

`tests/Mcrh.Domain.Tests/RegistrationContractTests.cs` reads these step files and the Custom API
files and fails when they no longer match the plug-ins.

**Custom API.** `mcrh_EvaluateComplaintClosure`, an action bound to `mcrh_qualitycomplaint`,
implemented by the `EvaluateComplaintClosure` plug-in class. No request parameters. Response:
`ReadyForClosure` (Boolean), `RiskLevel` (Integer), `BlockingConditionsJson`, `WarningsJson`,
`EvaluationVersion` (String), `EvaluatedAtUtc` (DateTime). The Closure Readiness control calls it.

**Code components (PCF).**
- `mcrh.Pcf.ClosureReadiness` (field control) from `src/pcf-closure-readiness`.
- `Mcrh.BatchImpactExplorer` (dataset control) from `src/pcf-batch-impact`.

**Business rules (8).** Each "require … when …" rule makes the columns required when its
condition holds and sets them back to optional otherwise. "Lock fields when closed or cancelled"
makes 30 complaint columns read-only on the form while Lifecycle is Closed or Cancelled and
editable again otherwise. Lifecycle itself is not locked, so when the PreValidation plug-in
refuses a close the user can set Lifecycle back and the form unlocks without discarding changes.

| Table | Rule |
|---|---|
| Quality Complaint | Complaint - require customer impact for high or critical risk |
| Quality Complaint | Complaint - lock fields when closed or cancelled |
| Manufacturing Investigation | Investigation - require findings and completion date when completed |
| Investigation Task | Investigation task - require notes and completion date when completed |
| Corrective Action | Corrective action - require verifier and date when verified |
| Customer Resolution | Customer resolution - require approval comments when rejected |
| Customer Resolution | Customer resolution - require credit reference for approved credit |
| Customer Resolution | Customer resolution - require replacement reference for approved replacement |

**Cloud flows (2).** Both use only the Dataverse connector, through the connection reference
`mcrh_sharedcommondataserviceforapps` ("MCRH Dataverse").
- `mcrh_DemoComplaintAudit`: when a complaint whose reference starts with `QC-DEMO-` is created,
  writes a Technical Audit row and an Integration Event. The event's external ID (its alternate
  key) is `DEMO-COMPLAINT-<complaint id>`, so each demo complaint gets its own event.
- `mcrh_DemoOverdueActionAudit`: daily at 07:30 UTC, lists overdue, unverified corrective actions
  named `DEMO-FLOW-*` and writes a Technical Audit row with their count.

**Other.** Form script web resource `mcrh_/scripts/quality-complaint-form.js`; three column
security profiles for integration diagnostics; Dataverse search configuration; four charts.

**Security roles (5).** The plug-ins write the rows the platform keeps on a user's behalf as
SYSTEM: the investigation and its three tasks (owned by the complaint's owner), the integration
request and the complaint's integration state, and the closure cache. They also read closure
facts as SYSTEM. So no role needs privileges on those tables just to save a complaint, and the
roles below only cover what each user does directly.

| Role | For | Needs |
|---|---|---|
| MCRH Quality Representative | Users who record complaints and agree resolutions with customers | Create, write, assign and share their own complaints and customer resolutions; read complaints and related rows in their business unit; read snapshots |
| MCRH Investigator | Users who run investigations | Create and write their own investigations, tasks and corrective actions; write complaints in their business unit; read related rows in their business unit; read snapshots and integration requests and events |
| MCRH Quality Manager | Users who review and close complaints | Organization-wide create, read, write, assign and share on complaints and the work tables; delete in their business unit; read the integration tables |
| MCRH Integration Operator | Users who watch and retry integration | Organization-wide read and write on the integration and snapshot tables (create and delete as well, to clean up); read and write complaints, read investigations |
| MCRH Azure Integration Application User | The application user of the Azure Functions | Create, read and write complaints (intake, integration state, snapshot links); read and write integration requests; create, read and write integration failures and product and batch snapshots; the matching append and append-to privileges. Nothing on investigations, tasks, actions, resolutions, technical audits or integration events |

A Custom API call reads the complaint as the caller first, so the caller needs read access to
that complaint.

**Custom connector.** "MCRH Integration API", generated from the Azure Functions OpenAPI
contract, with an API key (`api_key`, a Functions key) as the connection parameter. The host in
the definition is the placeholder `mcrh-functions.example`. It covers every operation in
`integration/openapi.json`, including `getComplaintStatus` (`GET /api/complaints/{complaintReference}`).
All operations, including `submitComplaint`, need the Functions key. Set the real Function App host per
environment after import (edit the connector's host, or re-import the definition with the right
host); never commit it.

**Environment variables (2).** Values in the solution are placeholders. Set the real values per
environment, for example in a deployment settings file for `pac solution import --settings-file`.

| Schema name | Type | Default | Purpose |
|---|---|---|---|
| `mcrh_AzureFunctionBaseUrl` | Text | `https://<function-app-host>` | Base URL of the MCRH Azure Functions app |
| `mcrh_PublicSiteBaseUrl` | Text | `https://<pages-project-host>` | Base URL of the public complaint intake site |

No component reads them yet. They are kept because they hold per-environment values that a flow
or app in this solution would need, and they do not repeat any setting that lives elsewhere.

## Changes from the export

The export is the unmanaged solution as it was in the Developer environment. This copy differs
on purpose:

1. **Four flows removed:** Critical Complaint Orchestration, Customer Resolution Approval,
   Overdue Action Reminder and Child Technical Audit. The first three use the Office 365 Outlook
   or Approvals connectors; Child Technical Audit is a child flow that only those three called.
   With them removed, the flows in the solution depend on Dataverse only. Their files, their root components in `Other/Solution.xml` and the two connection
   references only they used (`mcrh_sharedapprovals`, `mcrh_sharedoffice365outlook`) are gone.
   Nothing else in the solution referenced them.
2. **Business rules renamed.** They had the default names "New business rule", "Copy of New
   business rule" and "Copy of Copy of New business rule". They now have descriptive names and
   descriptions; workflow IDs and logic are unchanged.
3. **Environment-specific values replaced.** The canvas app had the environment's org URL in its
   data source metadata; it is now `https://yourorg.crm.dynamics.com` (the app binds to the
   current environment on import). The connector host is `mcrh-functions.example`.
4. **Missing dependency removed.** The export listed the canvas app's auto-generated mobile
   offline profile as a missing dependency, but the profile is not part of any solution. The
   dependency was removed from `Other/Solution.xml` and the app's metadata so import into a new
   environment does not stop on it. Not tested by an import.
5. **Review fixes after the export.** Not tested by an import:
   - The inactive business rule "Complaint - require customer impact for high or critical risk
     (draft copy)" was deleted with its root component. The two investigation rules got the else
     branch the other rules have, so their columns become optional again.
   - The "MCRH Website Application User" role was removed: intake goes through the Azure
     Functions, which use the integration application user. The "MCRH Azure Integration
     Application User" role lost the privileges the Functions do not use (technical audits,
     integration events, creating integration requests, reading investigations, tasks, actions
     and resolutions).
   - Five environment variables that nothing read were removed. `mcrh_ClosureEvaluationVersion`
     contradicted the version the Custom API returns (it comes from the code);
     `mcrh_SimulationModesAllowed` contradicted the Functions setting
     `MCRH_ALLOW_SIMULATION_MODES`; `mcrh_DefaultLegalEntity`, `mcrh_IntegrationMaxAttempts` and
     `mcrh_IntegrationBaseDelaySeconds` repeated Functions configuration.
   - The export listed Contact, User and the default app icon as missing dependencies on
     `msdynce_PortalPrivacyExtensions`, `msdyn_PowerAdminSettingsEmail` and
     `AppModuleWebResources`. Those are the solutions that last touched these components in the
     Developer environment, not something MCRHCore needs, and the components exist in every
     environment, so the entries were removed from `Other/Solution.xml`.
   - `mcrh_DemoComplaintAudit` wrote the constant `DEMO-COMPLAINT-EVENT` as the Integration
     Event's alternate key, so every demo complaint after the first failed; the key and names now
     come from the complaint. `mcrh_DemoOverdueActionAudit` lost an unused Compose, a variable
     that only held a constant, and the `$top=50` that made its count wrong above 50.
   - Plug-in step images were trimmed to the columns the plug-ins read, and the steps changed as
     described under Plug-ins.
   - The custom connector got `getComplaintStatus` and the function key on `submitComplaint`.
6. **Forms, views and labels after the first import.** Not tested by an import yet:
   - The main forms of every table except Quality Complaint were default stubs (Name, sometimes
     Owner), and every table's system views showed only Name and Created On. They were filled
     in as described under Components. On the complaint form the investigations, corrective
     actions and customer resolutions subgrids got their own sections; the last two were
     labelled "Manufacturing Investigations", and the investigations subgrid used a view that
     hid completed investigations.
   - "Complaint - lock fields when closed or cancelled" also locked Lifecycle and had no else
     branch, so after the plug-in refused a close the form stayed read-only. Lifecycle is no
     longer locked, and the rule unlocks the same 30 columns otherwise.
   - Display names ending in "UTC" or "(UTC)" lost the suffix (see above). Schema names did not
     change.
   - The Blocker Count, Warning Count and Closure Evaluated At fields under the Closure Readiness
     control are hidden. The control shows the same values and stays current after a refresh;
     the fields only updated after a page reload. They stay on the form because the control and
     the form script read them.
   - The form script looked up the Integration tab as `Integration`; the tab is named
     `tab_integration`, so it never hid the tab for complaints without integration.
   - Both PCF controls went from version 1.0.0 to 1.0.1 (see below).
7. **Plug-in changes since the last import.** The create plug-in rejects Closed, and the update
   step also runs on direct edits to calculated risk. The plug-ins ignore those edits during
   closure evaluation and save. The update image includes the product and batch keys so
   corrected identifiers detach obsolete snapshots. These changes have only been tested locally.
8. **Build outputs.** The plug-in package (`.nupkg`) is not committed; `map.xml` points pack at
   the `src/Mcrh.Plugins` build output. The PCF `bundle.js` files are committed, but as production
   builds of `src/pcf-*` (see below), not the bundles from the export.

## Build outputs in the solution

- **Plug-in package.** `pac solution pack --map map.xml` takes
  `pluginpackages/mcrh_Mcrh.Plugins/package/mcrh_Mcrh.Plugins.nupkg` from
  `src/Mcrh.Plugins/bin/Release/Mcrh.Plugins.1.0.0.nupkg`. The map path is relative to
  `MCRHCore/`. If the file does not exist, pac packs without it and does not fail, so use
  `pack.sh`, which checks the zip.
- **PCF controls.** pac 2.16.1 maps a control's `ControlManifest.xml` but takes `bundle.js`, css
  and resx only from the solution folder, so these files are committed. After changing a PCF,
  rebuild it, raise its version in `ControlManifest.Input.xml`, and run `sync-controls.sh`.
  Dataverse keeps the installed manifest when an imported control has the same version, so an
  unbumped change either does not arrive or makes the import fail. The production builds are
  deterministic, and `check-controls.sh` fails CI when the committed files differ from a fresh
  build or a changed control kept its version.
- **Canvas app.** The `.msapp` is kept as exported (apart from the org URL above).

## Pack and import

Requirements: .NET 10 SDK, the Power Platform CLI (`dotnet tool install --global
Microsoft.PowerApps.CLI.Tool`), and Node 22 with pnpm for the PCFs.

```bash
dotnet build src/Mcrh.Plugins -c Release        # produces the plug-in .nupkg
solution/pack.sh /tmp/MCRHCore.zip Unmanaged    # pac solution pack + content check
```

`pack.sh` runs:

```bash
pac solution pack --zipfile /tmp/MCRHCore.zip --folder solution/MCRHCore \
  --packagetype Unmanaged --map solution/map.xml
```

Import into an environment (sign in first with `pac auth create`):

```bash
pac solution import --path /tmp/MCRHCore.zip --publish-changes
```

When importing through the maker portal instead, run **Publish all customizations** afterwards:
the portal import does not publish, and forms and controls keep their old versions until then.
An unmanaged import never deletes components, so importing over an environment that already has
an older MCRHCore leaves the components removed above (flows, role, environment variables, draft
business rule) in place. Import into a fresh environment, or delete those components by hand.

After import: create the connection for "MCRH Dataverse" and turn on the two flows, set the
environment variable values, set the custom connector host and create its connection with a
Functions key, and assign the MCRH security roles. The model-driven app's role list in the
export contains only the System Administrator and System Customizer roles, so share the app with
the MCRH roles as well.

`.github/workflows/solution.yml` builds the plug-ins and PCFs and packs the solution on every
push and pull request to `main`. `.github/workflows/solution-deploy.yml` is a manual workflow
that packs and imports the solution into the environment named by its secrets; it has not been
run.

Synthetic sample data and its import script are in `data/sample`.

## Import results

**2026-12-08, CI artifact of commit `e8eb40b`, maker portal import over the existing install.**
The import failed while both PCF controls were still version 1.0.0: Dataverse kept the old
Closure Readiness manifest, which required a property the new form no longer passes. With the
versions raised to 1.0.1 it imported. Smoke test after publishing:

- PreOperation plug-in: risk and response due date as specified (Severe with impact → Critical,
  due in 4 h; Moderate without impact → Medium, due in 72 h).
- PostOperation plug-in: an investigation with its three mandatory tasks, created by SYSTEM and
  owned by the complaint owner.
- Async plug-in: a Pending integration request within about 5 s, key `mcrh-enrich-product-batch-…`.
- Closure Readiness control and Custom API: 4 blockers, evaluation version 1.1.0. Saving with
  Lifecycle = Closed was refused by the PreValidation plug-in.
- Batch Impact control: grouping by legal entity, item and batch was correct, but risk values
  read as empty. Fixed afterwards (choice values arrive as numeric strings).
- The lock business rule left the form read-only after the refused close, and most forms and
  views were defaults. Fixed afterwards (item 6 above).

**2026-12-08, CI artifact of commit `6b350ae`, maker portal import over the same install.**
Imported with 212 components and two expected warnings (the two flows were "deactivated and
replaced"); no form, view or business rule failed. Batch Impact only updated after its version
was raised to 1.0.2, because the environment already had a hand-edited 1.0.1 from the first
import; the repository now ships 1.0.2. After Publish All, the model-driven app ran the old
business rule for two more page loads. Smoke test:

- Lock rule: setting Lifecycle to Closed locks 30 fields and leaves Lifecycle editable; after the
  refused save, setting Lifecycle back unlocks them with nothing left to discard.
- Investigation and task forms, their subgrids, the complaint subgrid sections and the system
  views show the new columns; quick find for `BATCH-260421` returns the 5 matching complaints.
- Batch Impact: Critical tiles, risk filter, risk sort and risk bars work.
- Closure tab: the cached fields are hidden and the control shows counts, time and reasons.
- Integration tab: shown for a Pending complaint, hidden for one set to Not Required.

Not tested: the Open count with closed complaints in the view, and paging beyond 5,000 rows.
Fixed after this import: duplicate view names and the sort button's hover colour.

Screenshots from these imports are in [docs/media/screens](../docs/media/screens).
