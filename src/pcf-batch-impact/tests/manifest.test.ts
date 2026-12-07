import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const EXPECTED_PROPERTY_SETS = [
  { name: "mcrh_name", ofType: "SingleLine.Text", required: "true" },
  { name: "mcrh_legalentity", ofType: "SingleLine.Text", required: "true" },
  { name: "mcrh_itemnumber", ofType: "SingleLine.Text", required: "true" },
  { name: "mcrh_productname", ofType: "SingleLine.Text", required: "false" },
  { name: "mcrh_batchnumber", ofType: "SingleLine.Text", required: "true" },
  { name: "mcrh_qualitystatus", ofType: "OptionSet", required: "false" },
  { name: "mcrh_calculatedrisk", ofType: "OptionSet", required: "true" },
  { name: "mcrh_lifecycle", ofType: "OptionSet", required: "true" },
  { name: "mcrh_customerimpact", ofType: "Multiple", required: "false" },
  { name: "mcrh_status", ofType: "OptionSet", required: "false" },
];

describe("BatchImpactExplorer manifest", () => {
  it("declares every canonical dataset property set as a read-only input", () => {
    const xml = readFileSync(
      resolve("BatchImpactExplorer/ControlManifest.Input.xml"),
      "utf8",
    );
    const document = new DOMParser().parseFromString(xml, "application/xml");

    expect(document.querySelector("parsererror")).toBeNull();
    const propertySets = [
      ...document.querySelectorAll("data-set property-set"),
    ];
    expect(
      propertySets.map((propertySet) => ({
        name: propertySet.getAttribute("name"),
        ofType: propertySet.getAttribute("of-type"),
        required: propertySet.getAttribute("required"),
      })),
    ).toEqual(EXPECTED_PROPERTY_SETS);
    expect(propertySets).toHaveLength(10);
    expect(
      propertySets.every(
        (propertySet) => propertySet.getAttribute("usage") === "input",
      ),
    ).toBe(true);
  });
});
