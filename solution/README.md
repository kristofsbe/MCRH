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

Alternate keys:

| Table | Key columns |
|---|---|
| Quality Complaint | `mcrh_name` (Complaint Reference); `mcrh_source` + `mcrh_idempotencykey` |
| Manufacturing Investigation | `mcrh_name` |
| Product Snapshot | `mcrh_legalentity` + `mcrh_itemnumber` |
| Batch Snapshot | `mcrh_legalentity` + `mcrh_itemnumber` + `mcrh_batchnumber` |
| Integration Request | `mcrh_idempotencykey` |
| Integration Event | `mcrh_externaleventid` |

**Apps.**
- Quality Operations: model-driven app with the custom tables and the "MCRH Quality Operations
  Dashboard".
- MCRH Mobile Quality Capture: canvas app (`CanvasApps/*.msapp`, tablet layout) for listing,
  viewing and recording quality complaints, using the complaint, product, batch, corrective action
  and note tables.

**Plug-ins.** One plug-in package, `mcrh_Mcrh.Plugins`, built from `src/Mcrh.Plugins`. All steps
are on `mcrh_qualitycomplaint`:

| Plug-in class | Message | Stage | Mode | Filtering columns | Image |
|---|---|---|---|---|---|
| ValidateComplaintTransition | Update | PreValidation (10) | Sync | `mcrh_lifecycle` | PreImage |
| EnrichComplaintCreate | Create | PreOperation (20) | Sync | | |
| EnrichComplaintUpdate | Update | PreOperation (20) | Sync | batch, item, legal entity, serial, severity, customer impact | PreImage |
| InitializeInvestigation | Create | PostOperation (40) | Sync | | PostImage |
| PublishComplaintIntegrationRequest | Create | PostOperation (40) | Async | | PostImage |
| PublishComplaintIntegrationRequest | Update | PostOperation (40) | Async | batch, item, legal entity, serial | PostImage |

**Custom API.** `mcrh_EvaluateComplaintClosure`, an action bound to `mcrh_qualitycomplaint`,
implemented by the `EvaluateComplaintClosure` plug-in class. No request parameters. Response:
`ReadyForClosure` (Boolean), `RiskLevel` (Integer), `BlockingConditionsJson`, `WarningsJson`,
`EvaluationVersion` (String), `EvaluatedAtUtc` (DateTime). The Closure Readiness control calls it.

**Code components (PCF).**
- `mcrh.Pcf.ClosureReadiness` (field control) from `src/pcf-closure-readiness`.
- `Mcrh.BatchImpactExplorer` (dataset control) from `src/pcf-batch-impact`.

**Business rules (9).**

| Table | Rule |
|---|---|
| Quality Complaint | Complaint - require customer impact for high or critical risk |
| Quality Complaint | Complaint - lock fields when closed or cancelled |
| Quality Complaint | Complaint - require customer impact for high or critical risk (draft copy), inactive |
| Manufacturing Investigation | Investigation - require findings and completion date when completed |
| Investigation Task | Investigation task - require notes and completion date when completed |
| Corrective Action | Corrective action - require verifier and date when verified |
| Customer Resolution | Customer resolution - require approval comments when rejected |
| Customer Resolution | Customer resolution - require credit reference for approved credit |
| Customer Resolution | Customer resolution - require replacement reference for approved replacement |

**Cloud flows (2).** Both use only the Dataverse connector, through the connection reference
`mcrh_sharedcommondataserviceforapps` ("MCRH Dataverse").
- `mcrh_DemoComplaintAudit`: when a complaint whose reference starts with `QC-DEMO-` is created,
  writes a Technical Audit row and an Integration Event.
- `mcrh_DemoOverdueActionAudit`: daily at 07:30 UTC, lists overdue, unverified corrective actions
  named `DEMO-FLOW-*` and writes a Technical Audit row.

**Other.** Form script web resource `mcrh_/scripts/quality-complaint-form.js`; three column
security profiles for integration diagnostics; Dataverse search configuration; four charts.

**Security roles (6).** MCRH Quality Representative, MCRH Investigator, MCRH Quality Manager,
MCRH Integration Operator, MCRH Website Application User, MCRH Azure Integration Application
User. The last two are meant for application users (the intake website and the Azure Functions).

**Custom connector.** "MCRH Integration API", generated from the Azure Functions OpenAPI
contract, with an API key (`api_key`, a Functions key) as the connection parameter. The host in
the definition is the placeholder `mcrh-functions.example`. Set the real Function App host per
environment after import (edit the connector's host, or re-import the definition with the right
host); never commit it.

**Environment variables (7).** Values in the solution are defaults or placeholders only. Set the
real values per environment, for example in a deployment settings file for `pac solution import
--settings-file`.

| Schema name | Type | Default | Purpose |
|---|---|---|---|
| `mcrh_AzureFunctionBaseUrl` | Text | `https://<function-app-host>` | Base URL of the MCRH Azure Functions app |
| `mcrh_PublicSiteBaseUrl` | Text | `https://<pages-project-host>` | Base URL of the public complaint intake site |
| `mcrh_DefaultLegalEntity` | Text | `BE01` | Legal entity used when none is given |
| `mcrh_ClosureEvaluationVersion` | Text | `1.0.0` | Version of the closure rules reported by the Custom API |
| `mcrh_IntegrationMaxAttempts` | Number | `5` | Maximum attempts for an integration request |
| `mcrh_IntegrationBaseDelaySeconds` | Number | `30` | Base delay for integration retry backoff |
| `mcrh_SimulationModesAllowed` | Yes/No | `yes` | Whether F&O simulator failure modes may be requested |

None of the components in this solution read these variables yet; the plug-ins and Azure
Functions use their own configuration. They are kept as the place to hold per-environment values.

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
5. **Build outputs.** The plug-in package (`.nupkg`) is not committed; `map.xml` points pack at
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
  rebuild it and run `sync-controls.sh`. The production builds are deterministic, so CI warns when
  the committed files differ from a fresh build.
- **Canvas app.** The `.msapp` is kept as exported (apart from the org URL above).

## Pack and import

Requirements: .NET 8 SDK, the Power Platform CLI (`dotnet tool install --global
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
