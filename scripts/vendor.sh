#!/usr/bin/env bash
# Copy needle into an app, and record what was copied.
#
# The five Patchwork apps have three asset pipelines between them (jsbundling
# in Weave and Stash, importmap in Selvage, and plain static files in Krater's
# FastAPI), so there is no package manager they all share. needle is a
# dependency-free ES module with no build step, which means a copied file is a
# working file. So the apps vendor it and pin the version.
#
#   scripts/vendor.sh ../weave/vendor/needle
#
# It writes needle.js, needle.css, apps.json and NEEDLE-VERSION. The app's CI
# runs check-vendored.sh against NEEDLE-VERSION to catch a hand edit.
#
# apps.json is vendored with the code, not copied into the app's own config,
# because it is not the app's to change: it is the CORS allowlist and the link
# allowlist, so a quiet edit on one side widens who may read a person's search
# results there. Keeping it in this directory puts it under the same hash
# check as the code.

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
cp src/needle.js src/needle.css registry/apps.json "$target/"

{
  echo "# Written by needle's scripts/vendor.sh. Do not edit these files here:"
  echo "# change them in patchworklabsorg/needle and vendor again."
  echo "version $version"
  printf '%s  %s\n' "$(shasum -a 256 src/needle.js | cut -d' ' -f1)" needle.js
  printf '%s  %s\n' "$(shasum -a 256 src/needle.css | cut -d' ' -f1)" needle.css
  printf '%s  %s\n' "$(shasum -a 256 registry/apps.json | cut -d' ' -f1)" apps.json
} > "$target/NEEDLE-VERSION"

echo "vendored needle $version into $target"
cat "$target/NEEDLE-VERSION"
