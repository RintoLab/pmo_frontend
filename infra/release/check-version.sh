#!/usr/bin/env bash
set -euo pipefail

test "$(git rev-parse HEAD)" = "$GITHUB_SHA"
version="$(tr -d '[:space:]' < VERSION)"
[[ "$version" =~ ^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ &&
   "$version" == "$(node -p 'require("./package.json").version')" ]] ||
  { echo 'VERSION must be a stable x.y.z and match package.json.' >&2; exit 1; }
case "$GITHUB_REF" in
  refs/heads/main) tag=latest ;;
  "refs/tags/v$version") tag="v$version" ;;
  *) echo 'Expected main or a release tag v<VERSION> matching VERSION.' >&2; exit 1 ;;
esac
printf 'version=%s\ntag=%s\n' "$version" "$tag" >> "$GITHUB_OUTPUT"
