#!/usr/bin/env bash
set -Eeuo pipefail

if [[ $# -ne 3 ]]; then
  echo "usage: $0 NGINX_TEMPLATE DEPLOY_ROOT BACKEND_UPSTREAM" >&2
  exit 2
fi

nginx_template=$1
deploy_root=${2%/}
backend_upstream=${3%/}
nginx_config=/etc/nginx/conf.d/pmo_frontend.conf
default_site=/etc/nginx/sites-enabled/default
nginx_backup=
default_site_target=
rendered_config=
had_nginx_config=false
installed_nginx_config=false
disabled_default_site=false
configuration_committed=false

[[ -f $nginx_template ]] || { echo "nginx template does not exist: $nginx_template" >&2; exit 2; }
[[ $deploy_root =~ ^/[A-Za-z0-9._/-]+$ ]] || { echo "invalid deploy root: $deploy_root" >&2; exit 2; }
[[ $backend_upstream =~ ^https?://[A-Za-z0-9._:/-]+$ ]] || { echo "invalid backend upstream: $backend_upstream" >&2; exit 2; }
[[ $(id -u) -eq 0 ]] || { echo "nginx setup must run as root" >&2; exit 1; }

reload_nginx() {
  if systemctl is-active --quiet nginx; then
    systemctl reload nginx
  else
    systemctl enable --now nginx
  fi
}

rollback() {
  local exit_code=$?
  trap - ERR
  if [[ $configuration_committed == true ]]; then
    exit "$exit_code"
  fi

  echo "Nginx setup failed; restoring the previous configuration." >&2
  if [[ $installed_nginx_config == true ]]; then
    if [[ $had_nginx_config == true && -n $nginx_backup && -f $nginx_backup ]]; then
      cp -p "$nginx_backup" "$nginx_config"
    else
      rm -f "$nginx_config"
    fi
  fi
  if [[ $disabled_default_site == true ]]; then
    ln -s "$default_site_target" "$default_site"
  fi
  rm -f "$rendered_config" "$nginx_backup"
  if command -v nginx >/dev/null && nginx -t; then
    reload_nginx || true
  fi
  exit "$exit_code"
}
trap rollback ERR

packages=()
command -v nginx >/dev/null || packages+=(nginx)
command -v curl >/dev/null || packages+=(curl)
if (( ${#packages[@]} > 0 )); then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install --yes --no-install-recommends "${packages[@]}"
fi
command -v systemctl >/dev/null || { echo "systemctl is required on the Debian target" >&2; exit 1; }

install -d -m 0755 "$(dirname "$nginx_config")"
if [[ -f $nginx_config ]]; then
  had_nginx_config=true
  nginx_backup=$(mktemp /tmp/pmo_frontend-nginx.XXXXXX)
  cp -p "$nginx_config" "$nginx_backup"
fi

# Debian 自带的默认站点会抢占未匹配域名的请求；本服务作为内部 origin 时应成为默认站点。
if [[ -L $default_site ]]; then
  default_site_target=$(readlink "$default_site")
  if [[ $(readlink -f "$default_site") == /etc/nginx/sites-available/default ]]; then
    rm -f "$default_site"
    disabled_default_site=true
  else
    echo "$default_site is not the standard Debian default site; refusing to replace it" >&2
    exit 1
  fi
elif [[ -e $default_site ]]; then
  echo "$default_site exists but is not a symbolic link; refusing to replace it" >&2
  exit 1
fi

rendered_config=$(mktemp /tmp/pmo_frontend-nginx-rendered.XXXXXX)
sed \
  -e "s|__DEPLOY_ROOT__|$deploy_root|g" \
  -e "s|__BACKEND_UPSTREAM__|$backend_upstream|g" \
  "$nginx_template" > "$rendered_config"
installed_nginx_config=true
install -m 0644 "$rendered_config" "$nginx_config"
nginx -t
reload_nginx
configuration_committed=true
trap - ERR
rm -f "$rendered_config" "$nginx_backup"

echo "Installed $nginx_config and reloaded nginx"
