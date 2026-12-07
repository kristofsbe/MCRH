#!/usr/bin/env bash
# Packs solution/MCRHCore into a solution zip and checks that the build outputs made it in.
# Usage: solution/pack.sh [output.zip] [Unmanaged|Managed]
# Needs: pac CLI, and `dotnet build src/Mcrh.Plugins -c Release` run first.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
zip="${1:-$repo/solution/out/MCRHCore.zip}"
type="${2:-Unmanaged}"
nupkg="$repo/src/Mcrh.Plugins/bin/Release/Mcrh.Plugins.1.0.0.nupkg"

if [[ ! -f "$nupkg" ]]; then
  echo "Missing $nupkg. Run: dotnet build src/Mcrh.Plugins -c Release" >&2
  exit 1
fi

mkdir -p "$(dirname "$zip")"
rm -f "$zip"
pac solution pack \
  --zipfile "$zip" \
  --folder "$repo/solution/MCRHCore" \
  --packagetype "$type" \
  --map "$repo/solution/map.xml"

# pac does not fail when a mapped or referenced file is missing, so check the zip.
expected=(
  "pluginpackages/mcrh_Mcrh.Plugins/package/mcrh_Mcrh.Plugins.nupkg"
  "Controls/mcrh_mcrh.Pcf.ClosureReadiness/bundle.js"
  "Controls/mcrh_Mcrh.BatchImpactExplorer/bundle.js"
  "CanvasApps/mcrh_mcrhmobilequalitycapture_116ac_DocumentUri.msapp"
  "customizations.xml"
  "solution.xml"
)
listing="$(unzip -Z1 "$zip")"
for entry in "${expected[@]}"; do
  if ! grep -qxF "$entry" <<<"$listing"; then
    echo "Packed zip is missing $entry" >&2
    exit 1
  fi
done
echo "Packed $type solution: $zip ($(wc -c <"$zip") bytes, $(wc -l <<<"$listing") entries)"
