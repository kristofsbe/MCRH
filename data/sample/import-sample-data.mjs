#!/usr/bin/env node
// Imports the synthetic MCRH sample data into a Dataverse environment through the Web API.
//
//   node data/sample/import-sample-data.mjs              validate offline against solution/MCRHCore (default)
//   node data/sample/import-sample-data.mjs --apply      upsert all records
//   node data/sample/import-sample-data.mjs --verify     check that every record exists
//   node data/sample/import-sample-data.mjs --reset      delete the sample records, children first
//
// --apply and --reset need MCRH_DATAVERSE_URL (https://<org>.crm.dynamics.com) and
// MCRH_CONFIRM=YES. The access token comes from MCRH_DATAVERSE_TOKEN or, if unset, from
// `az account get-access-token --resource $MCRH_DATAVERSE_URL`.
// --dry-run prints the requests of --apply, --verify or --reset instead of sending them.
// --bypass-custom-logic sends the headers that skip custom plug-ins and Dataverse-triggered
// flows (needs the bypass privilege); without it the MCRH plug-ins run on every complaint.
//
// Records in tables with an alternate key are upserted and bound by that key, so a record
// that already exists with the same key (for example a QC-DEMO-* complaint created by hand)
// is updated instead of colliding. Tables without a key use the record's fixed GUID.

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const solutionDir = resolve(here, "../../solution/MCRHCore");
const data = JSON.parse(readFileSync(join(here, "sample-data.json"), "utf8"));

const setToTable = {
  accounts: "account",
  contacts: "contact",
  products: "mcrh_productsnapshot",
  batches: "mcrh_batchsnapshot",
  complaints: "mcrh_qualitycomplaint",
  investigations: "mcrh_manufacturinginvestigation",
  tasks: "mcrh_investigationtask",
  correctiveActions: "mcrh_correctiveaction",
  resolutions: "mcrh_customerresolution",
  integrationRequests: "mcrh_integrationrequest",
  integrationEvents: "mcrh_integrationevent",
  integrationFailures: "mcrh_integrationfailure",
  technicalAudits: "mcrh_technicalaudit",
};

// Columns on the two system tables that the sample data writes. Their full metadata is not in
// the solution, so they are declared here.
const systemColumns = {
  account: { name: { type: "nvarchar", maxLength: 160 }, accountnumber: { type: "nvarchar", maxLength: 20 } },
  contact: {
    firstname: { type: "nvarchar", maxLength: 50 },
    lastname: { type: "nvarchar", maxLength: 50 },
    emailaddress1: { type: "nvarchar", maxLength: 100 },
    parentcustomerid: { type: "customer" },
  },
};
const systemEntitySets = { account: "accounts", contact: "contacts" };
const systemLookups = { "contact.parentcustomerid->account": "parentcustomerid_account" };

// ---------------------------------------------------------------------------------------------
// Schema from the unpacked solution

const readXml = (path) => readFileSync(path, "utf8").replace(/^﻿/, "");
const tag = (xml, name) => xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1];

function loadSchema() {
  const optionSets = {};
  for (const file of readdirSync(join(solutionDir, "OptionSets"))) {
    const xml = readXml(join(solutionDir, "OptionSets", file));
    optionSets[file.replace(/\.xml$/, "")] = new Set([...xml.matchAll(/<option value="(\d+)"/g)].map((m) => Number(m[1])));
  }

  const tables = {};
  for (const table of new Set(Object.values(setToTable))) {
    const folder = readdirSync(join(solutionDir, "Entities")).find((f) => f.toLowerCase() === table);
    const xml = readXml(join(solutionDir, "Entities", folder, "Entity.xml"));
    const columns = { ...(systemColumns[table] ?? {}) };
    for (const [, body] of xml.matchAll(/<attribute PhysicalName="[^"]+">([\s\S]*?)<\/attribute>/g)) {
      const name = tag(body, "LogicalName").toLowerCase();
      columns[name] = {
        type: tag(body, "Type"),
        maxLength: Number(tag(body, "MaxLength") ?? 0) || undefined,
        optionSet: tag(body, "OptionSetName"),
        creatable: tag(body, "ValidForCreateApi") !== "0",
        updatable: tag(body, "ValidForUpdateApi") !== "0",
      };
    }
    const keys = [...xml.matchAll(/<EntityKey>([\s\S]*?)<\/EntityKey>/g)].map(([, body]) => ({
      name: tag(body, "LogicalName"),
      columns: [...body.matchAll(/<AttributeName>(.*?)<\/AttributeName>/g)].map((m) => m[1]),
    }));
    // Prefer the key with the fewest columns (for complaints: the Complaint Reference).
    keys.sort((a, b) => a.columns.length - b.columns.length);
    tables[table] = {
      entitySet: tag(xml, "EntitySetName") ?? systemEntitySets[table],
      primaryId: `${table}id`,
      columns,
      key: keys[0],
    };
  }

  const navigation = { ...systemLookups };
  const relDir = join(solutionDir, "Other", "Relationships");
  for (const file of readdirSync(relDir)) {
    const xml = readXml(join(relDir, file));
    for (const [, body] of xml.matchAll(/<EntityRelationship Name="[^"]+">([\s\S]*?)<\/EntityRelationship>/g)) {
      if (tag(body, "EntityRelationshipType") !== "OneToMany") continue;
      const from = tag(body, "ReferencingEntityName").toLowerCase();
      const column = tag(body, "ReferencingAttributeName").toLowerCase();
      const to = tag(body, "ReferencedEntityName").toLowerCase();
      const role = [...body.matchAll(/<EntityRelationshipRole>([\s\S]*?)<\/EntityRelationshipRole>/g)]
        .map(([, r]) => r)
        .find((r) => tag(r, "RelationshipRoleType") === "1");
      if (role) navigation[`${from}.${column}->${to}`] = tag(role, "NavigationPropertyName");
    }
  }
  return { tables, optionSets, navigation };
}

// ---------------------------------------------------------------------------------------------
// Offline validation

function validate(schema) {
  const errors = [];
  const bySeedKey = {};
  const ids = new Set();
  for (const setName of [...data.importOrder, ...data.resetOrder]) {
    if (!setToTable[setName] || !data.records[setName]) errors.push(`Unknown record set ${setName}.`);
  }
  if (data.syntheticOnly !== true) errors.push("sample-data.json must be marked syntheticOnly.");

  for (const [setName, records] of Object.entries(data.records)) {
    const table = schema.tables[setToTable[setName]];
    bySeedKey[setName] = new Map();
    const keyValues = new Set();
    if (data.expectedCounts?.[setName] !== undefined && data.expectedCounts[setName] !== records.length) {
      errors.push(`${setName}: expected ${data.expectedCounts[setName]} records, found ${records.length}.`);
    }
    for (const record of records) {
      const where = `${setName}.${record.seedKey}`;
      if (bySeedKey[setName].has(record.seedKey)) errors.push(`${where}: duplicate seedKey.`);
      bySeedKey[setName].set(record.seedKey, record);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(record.id ?? "")) errors.push(`${where}: invalid id.`);
      if (ids.has(record.id)) errors.push(`${where}: duplicate id.`);
      ids.add(record.id);

      for (const [column, value] of Object.entries(record.values)) {
        const meta = table.columns[column];
        if (!meta) { errors.push(`${where}: column ${column} is not in ${setToTable[setName]}.`); continue; }
        if (meta.creatable === false || meta.updatable === false) errors.push(`${where}: column ${column} is not writable.`);
        if (value === null) continue;
        switch (meta.type) {
          case "picklist":
          case "state":
          case "status":
            if (!Number.isInteger(value) || (meta.optionSet && !schema.optionSets[meta.optionSet]?.has(value))) {
              errors.push(`${where}: ${value} is not a value of ${meta.optionSet ?? column}.`);
            }
            break;
          case "bit":
            if (typeof value !== "boolean") errors.push(`${where}: ${column} must be true/false.`);
            break;
          case "int":
            if (!Number.isInteger(value)) errors.push(`${where}: ${column} must be an integer.`);
            break;
          case "datetime":
            if (typeof value !== "string" || Number.isNaN(Date.parse(value))) errors.push(`${where}: ${column} must be a date.`);
            break;
          case "nvarchar":
          case "ntext":
          case "memo":
            if (typeof value !== "string") errors.push(`${where}: ${column} must be text.`);
            else if (meta.maxLength && value.length > meta.maxLength) errors.push(`${where}: ${column} is longer than ${meta.maxLength}.`);
            break;
          default:
            errors.push(`${where}: column ${column} has type ${meta.type}, which this importer does not write.`);
        }
      }

      if (table.key) {
        const parts = table.key.columns.map((c) => record.values[c]);
        if (parts.some((p) => p === null || p === undefined || p === "")) errors.push(`${where}: missing alternate key value (${table.key.columns.join(", ")}).`);
        const joined = JSON.stringify(parts);
        if (keyValues.has(joined)) errors.push(`${where}: duplicate alternate key ${joined}.`);
        keyValues.add(joined);
      }
    }
  }

  for (const [setName, records] of Object.entries(data.records)) {
    const tableName = setToTable[setName];
    for (const record of records) {
      for (const [column, lookup] of Object.entries(record.lookups ?? {})) {
        const where = `${setName}.${record.seedKey}.${column}`;
        if (!bySeedKey[lookup.set]?.has(lookup.seedKey)) errors.push(`${where}: target ${lookup.set}.${lookup.seedKey} not found.`);
        if (!schema.navigation[`${tableName}.${column}->${setToTable[lookup.set]}`]) {
          errors.push(`${where}: no relationship ${tableName}.${column} -> ${setToTable[lookup.set]} in the solution.`);
        }
        if (data.importOrder.indexOf(lookup.set) > data.importOrder.indexOf(setName)) {
          errors.push(`${where}: ${lookup.set} is imported after ${setName}.`);
        }
      }
    }
  }
  return { errors, bySeedKey, count: ids.size };
}

// ---------------------------------------------------------------------------------------------
// Web API

const keyLiteral = (value) =>
  typeof value === "string" ? `'${encodeURIComponent(value.replace(/'/g, "''"))}'` : String(value);

function address(schema, setName, record) {
  const table = schema.tables[setToTable[setName]];
  if (!table.key) return `${table.entitySet}(${record.id})`;
  const parts = table.key.columns.map((c) => `${c}=${keyLiteral(record.values[c])}`);
  return `${table.entitySet}(${parts.join(",")})`;
}

function payload(schema, setName, record, bySeedKey) {
  const tableName = setToTable[setName];
  // Key columns stay in the body (same values as in the URL) so create plug-ins see them in Target.
  const body = { ...record.values };
  for (const [column, lookup] of Object.entries(record.lookups ?? {})) {
    const nav = schema.navigation[`${tableName}.${column}->${setToTable[lookup.set]}`];
    const target = bySeedKey[lookup.set].get(lookup.seedKey);
    body[`${nav}@odata.bind`] = `/${address(schema, lookup.set, target)}`;
  }
  return body;
}

async function connect(bypass) {
  const url = (process.env.MCRH_DATAVERSE_URL ?? "").replace(/\/$/, "");
  if (!/^https:\/\/[a-z0-9.-]+$/i.test(url)) throw new Error("Set MCRH_DATAVERSE_URL, for example https://yourorg.crm.dynamics.com");
  const token =
    process.env.MCRH_DATAVERSE_TOKEN ??
    execFileSync("az", ["account", "get-access-token", "--resource", url, "--query", "accessToken", "--output", "tsv"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    }).trim();
  return async (path, options = {}) =>
    fetch(`${url}/api/data/v9.2/${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/json",
        "OData-MaxVersion": "4.0",
        "OData-Version": "4.0",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(bypass ? { "MSCRM.BypassBusinessLogicExecution": "CustomSync,CustomAsync", "MSCRM.SuppressCallbackRegistrationExpanderJob": "true" } : {}),
        ...(options.headers ?? {}),
      },
    });
}

async function eachLimited(items, action, limit = 5) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await action(items[next++]);
  });
  await Promise.all(workers);
}

const failure = async (response, what) => {
  let message = "";
  try { message = (await response.json())?.error?.message ?? ""; } catch { /* no body */ }
  return new Error(`${what} failed with HTTP ${response.status}${message ? `: ${message}` : ""}`);
};

// ---------------------------------------------------------------------------------------------

const modes = ["--apply", "--verify", "--reset"].filter((m) => process.argv.includes(m));
if (modes.length > 1) throw new Error("Use only one of --apply, --verify, --reset.");
const mode = modes[0] ?? "--validate";
const bypass = process.argv.includes("--bypass-custom-logic");
const dryRun = process.argv.includes("--dry-run");

if (!existsSync(solutionDir)) throw new Error(`Solution folder not found: ${solutionDir}`);
const schema = loadSchema();
const { errors, bySeedKey, count } = validate(schema);
if (errors.length) {
  for (const e of errors) console.error(e);
  console.error(`${errors.length} problem(s) in sample-data.json.`);
  process.exit(1);
}
console.log(`sample-data.json is valid against solution/MCRHCore: ${count} records in ${Object.keys(data.records).length} tables.`);
if (mode === "--validate") process.exit(0);

if (!dryRun && mode !== "--verify" && process.env.MCRH_CONFIRM !== "YES") {
  throw new Error("Set MCRH_CONFIRM=YES to write to the environment in MCRH_DATAVERSE_URL.");
}
const request = dryRun
  ? async (path, options = {}) => {
      console.log(`${options.method ?? "GET"} ${path}${options.body ? ` ${options.body}` : ""}`);
      return { ok: true, status: 204 };
    }
  : await connect(bypass && mode !== "--verify");

if (mode === "--apply") {
  for (const setName of data.importOrder) {
    await eachLimited(data.records[setName], async (record) => {
      const response = await request(address(schema, setName, record), {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify(payload(schema, setName, record, bySeedKey)),
      });
      if (!response.ok) throw await failure(response, `Upsert of ${setName}.${record.seedKey}`);
    });
    console.log(`Upserted ${data.records[setName].length} ${setName}.`);
  }
}

if (mode === "--verify") {
  for (const setName of data.importOrder) {
    const table = schema.tables[setToTable[setName]];
    await eachLimited(data.records[setName], async (record) => {
      const response = await request(`${address(schema, setName, record)}?$select=${table.primaryId}`);
      if (!response.ok) throw await failure(response, `Lookup of ${setName}.${record.seedKey}`);
    });
    console.log(`Found ${data.records[setName].length} ${setName}.`);
  }
}

if (mode === "--reset") {
  for (const setName of data.resetOrder) {
    await eachLimited(data.records[setName], async (record) => {
      const response = await request(address(schema, setName, record), { method: "DELETE" });
      if (!response.ok && response.status !== 404) throw await failure(response, `Delete of ${setName}.${record.seedKey}`);
    });
    console.log(`Deleted ${data.records[setName].length} ${setName} (missing ones skipped).`);
  }
}
