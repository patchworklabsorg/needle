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

if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "refusing: the needle checkout has uncommitted changes, so the version would be a lie" >&2
  exit 1
fi

# The marker says "this is what needle shipped", and the app's CI reads it as verification. So say it only
# about a commit that needle really shipped: an exact tag, or a commit already on origin/main. Without
# this, a registry edited on a branch gets a hash that reads as verified in five apps.
#
# NEEDLE_VENDOR_UNRELEASED=1 skips the provenance check and marks the version. needle's own CI uses it,
# because a pull request's HEAD is on no branch yet; so can a developer trying a change in an app before
# pushing it. Never commit a copy vendored that way: the "+unreleased" in the marker says what it is.
# A tag is the version's name, never the proof: `git tag wip` on any commit would otherwise pass. The
# proof is that the commit is on origin/main.
version=$(git describe --tags --exact-match 2>/dev/null || git rev-parse --short HEAD)
if ! git merge-base --is-ancestor HEAD origin/main 2>/dev/null; then
  if [ "${NEEDLE_VENDOR_UNRELEASED:-0}" != "1" ]; then
    echo "refusing: HEAD is not on origin/main, so the version would claim more than it can" >&2
    echo "  push to main first, then tag the release" >&2
    echo "  to try it in an app before then: NEEDLE_VENDOR_UNRELEASED=1 scripts/vendor.sh $target" >&2
    exit 1
  fi
  echo "warning: vendoring $version, which needle has not released" >&2
  version="$version+unreleased"
fi

# The registry is the CORS allowlist and the link allowlist. Never hand an app a copy that needle's own
# rules reject.
node scripts/check-registry.mjs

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
