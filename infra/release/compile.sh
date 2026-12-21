#!/usr/bin/env bash
set -euo pipefail

corepack pnpm@11.18.0 install --frozen-lockfile
corepack pnpm@11.18.0 test
corepack pnpm@11.18.0 run build

work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/context/infra/release/nginx" "$work/context/src" "$work/compiled/app"
cp infra/release/Dockerfile "$work/context/"
cp src/runtime-config.mjs "$work/context/src/"
cp infra/release/nginx/{compose-upstream.conf,pmo_frontend.conf.template,write-config.mjs,40-browser-config.sh} "$work/context/infra/release/nginx/"
mv dist "$work/compiled/app/"
tar --create --file image-input.tar --directory "$work" context compiled
