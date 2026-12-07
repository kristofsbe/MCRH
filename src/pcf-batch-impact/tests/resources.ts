import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { resolveStrings, type Strings } from "../BatchImpactExplorer/i18n";

// Reads the control's resx file, so tests see the same strings as the platform
// and a key missing from the resx shows up as the bare key.
export function readResx(): Map<string, string> {
  const xml = readFileSync(
    resolve(
      __dirname,
      "../BatchImpactExplorer/strings/BatchImpactExplorer.1033.resx",
    ),
    "utf8",
  );
  const document = new DOMParser().parseFromString(xml, "application/xml");
  return new Map(
    [...document.querySelectorAll("data")].map((data) => [
      data.getAttribute("name") ?? "",
      data.querySelector("value")?.textContent ?? "",
    ]),
  );
}

export function resxResources(): ComponentFramework.Resources {
  const values = readResx();
  return {
    getString: (key: string) => values.get(key) ?? key,
    getResource: () => undefined,
  } as ComponentFramework.Resources;
}

export const STRINGS: Strings = resolveStrings(resxResources());
