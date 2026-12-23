#!/usr/bin/env bash
# Check a vendored copy of needle against the hashes recorded when it was
# vendored. Copy this script into the app beside the vendored files and run it
# in the app's CI.
#
#   scripts/check-vendored.sh app/assets/needle
#
# It needs no network, so it is cheap to run on every pull request. It catches
# a hand edit to the vendored copy, which is the failure that would otherwise
# be silent: the app keeps working and quietly drifts from every other app.
# It does not catch the copy being old. That is deliberate: an app pins its
# own version and upgrades when it chooses.

set -euo pipefail

#: Everything vendor.sh writes. The marker must name all of them: without this the marker is the only
#: list of what gets checked, so deleting a line, or vendoring with a version of vendor.sh that did not
#: copy apps.json, silently drops a file out of the check.
files="needle.js needle.css apps.json"

dir=${1:-}
if [ -z "$dir" ]; then
  echo "usage: check-vendored.sh <directory holding NEEDLE-VERSION>" >&2
  exit 2
fi

marker="$dir/NEEDLE-VERSION"
if [ ! -f "$marker" ]; then
  echo "no $marker: this copy was not written by needle's vendor.sh" >&2
  exit 1
fi

status=0

for name in $files; do
  if ! grep -q "  $name\$" "$marker"; then
    echo "marker does not record $name: re-run needle's scripts/vendor.sh" >&2
    status=1
  fi
done

# `|| [ -n "$want" ]`: `read` returns false on a last line with no trailing newline, and apps.json is the
# last line. Without this, stripping that newline skips it.
while read -r want file || [ -n "$want" ]; do
  case $want in \#* | version) continue ;; esac
  path="$dir/$file"
  if [ ! -f "$path" ]; then
    echo "missing: $path" >&2
    status=1
    continue
  fi
  got=$(shasum -a 256 "$path" | cut -d' ' -f1)
  if [ "$got" != "$want" ]; then
    echo "changed: $path was edited after it was vendored" >&2
    echo "  recorded $want" >&2
    echo "  found    $got" >&2
    status=1
  fi
done < "$marker"

if [ "$status" -eq 0 ]; then
  echo "vendored needle matches $marker ($(grep '^version ' "$marker" | cut -d' ' -f2))"
fi
exit "$status"
