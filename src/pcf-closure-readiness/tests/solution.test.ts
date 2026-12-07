import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const CONTROL = resolve(__dirname, "../ClosureReadiness");
const ENTITY = resolve(__dirname, "../../../solution/MCRHCore/Entities/mcrh_qualitycomplaint");
const FORM = `${ENTITY}/FormXml/main/{9db7bec2-247f-f111-ab0e-000d3adb3365}.xml`;
const CONTROL_NAME = "mcrh_mcrh.Pcf.ClosureReadiness";

function parseXml(path: string): Document {
  const document = new DOMParser().parseFromString(
    readFileSync(path, "utf8").replace(/^\uFEFF/, ""),
    "application/xml",
  );
  expect(document.querySelector("parsererror")).toBeNull();
  return document;
}

function properties(manifest: Document): string[][] {
  return Array.from(manifest.querySelectorAll("control > property")).map((property) => [
    property.getAttribute("name") ?? "",
    property.getAttribute("of-type") ?? "",
  ]);
}

describe("Closure Readiness solution configuration", () => {
  const manifest = parseXml(`${CONTROL}/ControlManifest.Input.xml`);
  const declared = properties(manifest);

  it.each(["0", "1", "2"])("binds every manifest property on form factor %s", (formFactor) => {
    const control = Array.from(parseXml(FORM).querySelectorAll("customControl")).find(
      (candidate) =>
        candidate.getAttribute("name") === CONTROL_NAME &&
        candidate.getAttribute("formFactor") === formFactor,
    );
    const bound = Array.from(control?.querySelector("parameters")?.children ?? []).map(
      (parameter) => [parameter.tagName, parameter.getAttribute("type") ?? ""],
    );
    expect(bound).toEqual(declared);
  });

  it("reads a User Local date-time column, which the timestamp comparison relies on", () => {
    const entity = parseXml(`${ENTITY}/Entity.xml`);
    const column = entity.querySelector('attribute[PhysicalName="mcrh_closureevaluatedatutc"]');
    expect(column?.querySelector("Behavior")?.textContent).toBe("1");
  });

  it("ships a built manifest with the same properties", () => {
    const built = parseXml(
      resolve(__dirname, `../../../solution/MCRHCore/Controls/${CONTROL_NAME}/ControlManifest.xml`),
    );
    expect(properties(built)).toEqual(declared);
  });

  it("finds every manifest and view resource key in the resx file", () => {
    const resx = readFileSync(`${CONTROL}/strings/ClosureReadiness.1033.resx`, "utf8");
    const available = new Set([...resx.matchAll(/<data name="([^"]+)"/g)].map((match) => match[1]));
    const manifestKeys = [
      ...readFileSync(`${CONTROL}/ControlManifest.Input.xml`, "utf8").matchAll(
        /(?:display-name-key|description-key)="([^"]+)"/g,
      ),
    ].map((match) => match[1]);
    // Every PascalCase string literal in the view is a resource key.
    const viewKeys = [
      ...readFileSync(`${CONTROL}/view.ts`, "utf8").matchAll(/"([A-Z][A-Za-z]+(?:_[A-Za-z]+)*)"/g),
    ].map((match) => match[1]);

    expect(viewKeys.length).toBeGreaterThan(20);
    expect([...manifestKeys, ...viewKeys].filter((key) => !available.has(key))).toEqual([]);
  });
});
