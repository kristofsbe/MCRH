#!/usr/bin/env bash
# Copies the PCF build outputs (src/pcf-*/out/controls) into the unpacked solution.
# Run after `pnpm --filter "./src/pcf-*" run build:production`.
# pac solution pack cannot map control resources (only ControlManifest.xml), so the
# built control files are committed under solution/MCRHCore/Controls.
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
controls="$repo/solution/MCRHCore/Controls"

sync() {
  local out="$repo/$1" target="$controls/$2"
  if [[ ! -f "$out/bundle.js" ]]; then
    echo "Missing build output: $out/bundle.js (build the PCF first)" >&2
    exit 1
  fi
  cp "$out/bundle.js" "$out/ControlManifest.xml" "$target/"
  cp "$out"/css/*.css "$target/css/"
  cp "$out"/strings/*.resx "$target/strings/"
  echo "Synced $1 -> solution/MCRHCore/Controls/$2"
}

sync src/pcf-closure-readiness/out/controls/ClosureReadiness mcrh_mcrh.Pcf.ClosureReadiness
sync src/pcf-batch-impact/out/controls/BatchImpactExplorer mcrh_Mcrh.BatchImpactExplorer
