#!/usr/bin/env bash
# Copy needle into an app, and record what was copied.
#
# The five Patchwork apps have three asset pipelines between them (jsbundling
# in Weave and Stash, importmap in Selvage, and plain static files in Krater's
# FastAPI), so there is no package manager they all share. needle is a
# dependency-free ES module with no build step, which means a copied file is a
# working file. So the apps vendor it and pin the version.
#
#   scripts/vendor.sh ../weave/app/assets/needle
#
# It writes needle.js, needle.css and NEEDLE-VERSION. The app's CI runs
# check-vendored.sh against NEEDLE-VERSION to catch a hand edit.

set -euo pipefail

target=${1:-}
if [ -z "$target" ]; then
  echo "usage: scripts/vendor.sh <target directory>" >&2
  exit 2
fi

here=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)
cd "$here"

version=$(git describe --tags --exact-match 2>/dev/null || git rev-parse --short HEAD)
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "refusing: the needle checkout has uncommitted changes, so the version would be a lie" >&2
  exit 1
fi

mkdir -p "$target"
cp src/needle.js src/needle.css "$target/"

{
  echo "# Written by needle's scripts/vendor.sh. Do not edit needle.js or"
  echo "# needle.css here: change them in patchworklabsorg/needle and vendor again."
  echo "version $version"
  for file in needle.js needle.css; do
    printf '%s  %s\n' "$(shasum -a 256 "src/$file" | cut -d' ' -f1)" "$file"
  done
} > "$target/NEEDLE-VERSION"

echo "vendored needle $version into $target"
cat "$target/NEEDLE-VERSION"
