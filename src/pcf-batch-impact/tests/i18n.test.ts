import { describe, expect, it } from "vitest";
import {
  DEFAULT_STRINGS,
  interpolateResource,
  resolveStrings,
} from "../BatchImpactExplorer/i18n";

describe("localization resources", () => {
  it("resolves translated values and falls back when a key is unavailable", () => {
    const service = {
      getString: (key: string) =>
        key === "Explorer_Title" ? "Batchimpact" : key,
    } as ComponentFramework.Resources;
    const strings = resolveStrings(service);
    expect(strings.title).toBe("Batchimpact");
    expect(strings.errorTitle).toBe(DEFAULT_STRINGS.errorTitle);
  });

  it("interpolates repeated resource placeholders", () => {
    expect(interpolateResource("{0} of {1}; again {0}", 8, 100)).toBe(
      "8 of 100; again 8",
    );
  });
});
