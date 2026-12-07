import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DATASET_COLUMNS } from "../BatchImpactExplorer/dataset";

// The view that hosts the control, in the unpacked MCRHCore solution.
const SOLUTION = resolve(__dirname, "../../../solution/MCRHCore");
const VIEW = `${SOLUTION}/Entities/mcrh_qualitycomplaint/SavedQueries/{c3e9219a-52b5-499f-a791-72bbafa16a26}.xml`;
const CONTROL_NAME = "mcrh_Mcrh.BatchImpactExplorer";

function parseXml(path: string): Document {
  const document = new DOMParser().parseFromString(
    readFileSync(path, "utf8").replace(/^\uFEFF/, ""),
    "application/xml",
  );
  expect(document.querySelector("parsererror")).toBeNull();
  return document;
}

function propertySets(manifest: Document): Element[] {
  return [
    ...manifest.querySelectorAll("data-set[name='complaints'] property-set"),
  ];
}

describe("Batch Impact Explorer solution configuration", () => {
  const manifest = parseXml(
    resolve(__dirname, "../BatchImpactExplorer/ControlManifest.Input.xml"),
  );
  const names = propertySets(manifest).map((set) => set.getAttribute("name"));
  const view = parseXml(VIEW);

  it("reads exactly the property sets the manifest declares", () => {
    expect(new Set(Object.values(DATASET_COLUMNS))).toEqual(new Set(names));
  });

  it.each(["0", "1", "2"])(
    "binds the control and every property set on form factor %s",
    (formFactor) => {
      const control = [...view.querySelectorAll("customControl")].find(
        (candidate) => candidate.getAttribute("formFactor") === formFactor,
      );
      expect(control?.getAttribute("name")).toBe(CONTROL_NAME);

      const binding = control?.querySelector("data-set[name='complaints']");
      const bound = [...(binding?.children ?? [])]
        .filter((child) => child.tagName !== "ViewId")
        .map((child) => [child.tagName, child.textContent]);
      expect(bound).toEqual(names.map((name) => [name, name]));
    },
  );

  it("fetches and shows every bound column in the view", () => {
    const attributes = [
      ...view.querySelectorAll("fetch entity > attribute"),
    ].map((attribute) => attribute.getAttribute("name"));
    const cells = [...view.querySelectorAll("grid row cell")].map((cell) =>
      cell.getAttribute("name"),
    );
    for (const name of names) {
      expect(attributes).toContain(name);
      expect(cells).toContain(name);
    }
  });

  it("ships a built manifest with the same property sets", () => {
    const built = parseXml(
      `${SOLUTION}/Controls/${CONTROL_NAME}/ControlManifest.xml`,
    );
    const summary = (sets: Element[]) =>
      sets.map((set) => [
        set.getAttribute("name"),
        set.getAttribute("of-type"),
        set.getAttribute("required"),
      ]);
    expect(summary(propertySets(built))).toEqual(
      summary(propertySets(manifest)),
    );
  });
});
