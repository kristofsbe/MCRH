import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  interpolateResource,
  RESOURCE_KEYS,
  resolveStrings,
} from "../BatchImpactExplorer/i18n";
import { readResx } from "./resources";

describe("localization resources", () => {
  it("finds every string the control uses in the resx file", () => {
    const resx = readResx();
    const missing = Object.values(RESOURCE_KEYS).filter(
      (key) => !resx.has(key),
    );
    expect(missing).toEqual([]);
  });

  it("finds every manifest display and description key in the resx file", () => {
    const resx = readResx();
    const manifest = readFileSync(
      resolve(__dirname, "../BatchImpactExplorer/ControlManifest.Input.xml"),
      "utf8",
    );
    const keys = [
      ...manifest.matchAll(/(?:display-name-key|description-key)="([^"]+)"/g),
    ].map((match) => match[1]!);
    expect(keys.filter((key) => !resx.has(key))).toEqual([]);
  });

  it("takes each string from the platform resource service", () => {
    const strings = resolveStrings({
      getString: (key: string) => `translated:${key}`,
    } as ComponentFramework.Resources);
    expect(strings.title).toBe("translated:Explorer_Title");
  });

  it("interpolates repeated resource placeholders", () => {
    expect(interpolateResource("{0} of {1}; again {0}", 8, 100)).toBe(
      "8 of 100; again 8",
    );
  });
});
