#!/usr/bin/env bash
set -Eeuo pipefail

if [[ $# -ne 5 ]]; then
  echo "usage: $0 stage|activate RELEASE_ID ARCHIVE DEPLOY_ROOT KEEP_RELEASES" >&2
  exit 2
fi

operation=$1
release_id=$2
archive=$3
deploy_root=${4%/}
keep_releases=$5

[[ $operation == stage || $operation == activate ]] || { echo "invalid operation: $operation" >&2; exit 2; }
[[ $release_id =~ ^[A-Za-z0-9._-]+$ ]] || { echo "invalid release id: $release_id" >&2; exit 2; }
[[ $deploy_root =~ ^/[A-Za-z0-9._/-]+$ ]] || { echo "invalid deploy root: $deploy_root" >&2; exit 2; }
[[ $keep_releases =~ ^[1-9][0-9]*$ ]] || { echo "invalid release retention count: $keep_releases" >&2; exit 2; }

releases_dir="$deploy_root/releases"
release_dir="$releases_dir/$release_id"
current_link="$deploy_root/current"

switch_current() {
  local target=$1
  local next_link="$deploy_root/.current.$$.tmp"
  rm -f "$next_link"
  ln -s "$target" "$next_link"
  mv -Tf "$next_link" "$current_link"
}

stage_release() {
  local staging_dir="$releases_dir/.${release_id}.tmp.$$"
  [[ -f $archive ]] || { echo "release archive does not exist: $archive" >&2; exit 2; }
  [[ ! -e $release_dir ]] || { echo "release directory already exists: $release_dir" >&2; exit 1; }

  install -d -m 0755 "$releases_dir"
  rm -rf "$staging_dir"
  trap 'rm -rf "$staging_dir"' EXIT
  install -d -m 0755 "$staging_dir"
  tar --extract --gzip --file "$archive" --directory "$staging_dir" --no-same-owner --no-same-permissions
  [[ -f "$staging_dir/index.html" ]] || { echo "release does not contain index.html" >&2; exit 1; }
  mv "$staging_dir" "$release_dir"
  trap - EXIT
  echo "Staged $release_id in $release_dir"
}

activate_release() {
  local previous_release=
  local had_current=false
  local activation_committed=false

  [[ -f "$release_dir/index.html" ]] || { echo "staged release does not exist: $release_dir" >&2; exit 1; }
  command -v curl >/dev/null || { echo "curl is required for deployment verification" >&2; exit 1; }
  if [[ -L $current_link ]]; then
    had_current=true
    previous_release=$(readlink "$current_link")
  elif [[ -e $current_link ]]; then
    echo "$current_link exists but is not a symbolic link" >&2
    exit 1
  fi

  rollback_activation() {
    local exit_code=$?
    trap - ERR
    if [[ $activation_committed == false ]]; then
      echo "Deployment verification failed; restoring the previous frontend release." >&2
      if [[ $had_current == true ]]; then
        switch_current "$previous_release"
      else
        rm -f "$current_link"
      fi
    fi
    exit "$exit_code"
  }

  verify_deployment() {
    local attempt api_status socket_status
    for attempt in {1..10}; do
      api_status=$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' \
        --max-time 10 http://127.0.0.1/api/v1 || true)
      socket_status=$(curl --silent --show-error --output /dev/null --write-out '%{http_code}' \
        --max-time 10 'http://127.0.0.1/socket/websocket?vsn=2.0.0' || true)

      if curl --fail --silent --show-error --max-time 10 http://127.0.0.1/ | grep -q '<div id="root"></div>' \
        && curl --fail --silent --show-error --max-time 10 http://127.0.0.1/runtime-config.js | grep -q '__RINTO_CONFIG__' \
        && [[ $api_status =~ ^[1-4][0-9][0-9]$ ]] \
        && [[ $socket_status =~ ^[1-4][0-9][0-9]$ ]]; then
        echo "Deployment health check passed (API HTTP $api_status, socket HTTP $socket_status)."
        return 0
      fi

      echo "Health check attempt $attempt/10 failed (API HTTP ${api_status:-000}, socket HTTP ${socket_status:-000}); retrying..." >&2
      sleep 2
    done
    return 1
  }

  switch_current "$release_dir"
  trap rollback_activation ERR
  verify_deployment
  activation_committed=true
  trap - ERR

  # 健康检查成功后再清理旧版本；只删除 releases 下的真实目录。
  mapfile -t stale_releases < <(
    find "$releases_dir" -mindepth 1 -maxdepth 1 -type d -printf '%T@ %p\n' \
      | sort -nr \
      | tail -n "+$((keep_releases + 1))" \
      | cut -d' ' -f2-
  )
  if (( ${#stale_releases[@]} > 0 )); then
    rm -rf -- "${stale_releases[@]}"
  fi

  echo "Activated and verified $release_id at $current_link"
}

case $operation in
  stage) stage_release ;;
  activate) activate_release ;;
esac
