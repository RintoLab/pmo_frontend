#!/bin/sh
set -eu
if [ -e /usr/share/nginx/html/runtime-config.js ]; then
    echo 'Legacy runtime-config.js found. Migrate the frontend env and remove the mount before starting.' >&2
    exit 1
fi
exec njs -n QuickJS -p /opt/pmo -m /opt/pmo/write-config.mjs
