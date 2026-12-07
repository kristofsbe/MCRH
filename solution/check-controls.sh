#!/usr/bin/env bash
# Checks the PCF controls committed under solution/MCRHCore/Controls.
#  1. They match a fresh production build of src/pcf-* (run sync-controls.sh first).
#  2. A control that changed since <base-ref> has a higher version. Dataverse keeps the
#     installed manifest when an import carries the same version, so an unbumped change
#     either does not arrive or fails the import against forms that use the new manifest.
# Usage: solution/check-controls.sh [base-ref]
set -euo pipefail
repo="$(cd "$(dirname "$0")/.." && pwd)"
controls="solution/MCRHCore/Controls"
base="${1:-}"
cd "$repo"

if ! git diff --quiet -- "$controls"; then
  echo "The committed controls differ from a fresh build. Run the PCF production builds and" >&2
  echo "solution/sync-controls.sh, then commit the result:" >&2
  git diff --stat -- "$controls" >&2
  exit 1
fi

if [[ -z "$base" ]] || ! git rev-parse --verify --quiet "$base^{commit}" >/dev/null; then
  echo "Controls match the build; no base ref to compare versions against."
  exit 0
fi

version_of() { # <rev> <manifest path>
  git show "$1:$2" 2>/dev/null | grep -o '<control [^>]*' | grep -o ' version="[^"]*"' | cut -d'"' -f2
}

status=0
for dir in "$controls"/*/; do
  dir="${dir%/}"
  manifest="$dir/ControlManifest.xml"
  if git diff --quiet "$base" HEAD -- "$dir"; then
    continue
  fi
  old="$(version_of "$base" "$manifest")"
  new="$(version_of HEAD "$manifest")"
  if [[ -n "$old" && "$(printf '%s\n%s\n' "$old" "$new" | sort -V | tail -n1)" == "$old" ]]; then
    echo "$dir changed since $base but its version is still $new (was $old)." >&2
    echo "Raise the version in src/pcf-*/*/ControlManifest.Input.xml and rebuild." >&2
    status=1
  fi
done
[[ $status -eq 0 ]] && echo "Controls match the build; changed controls have a higher version than in $base."
exit $status
