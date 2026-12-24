ARG NODE_IMAGE=gitea.kenton.wang/rinto/sandbox-node-24-10:latest
FROM ${NODE_IMAGE}

USER root

# Use the pinned Node toolchain directly instead of worktree-dependent mise shims.
# Redirect Corepack, npm, pnpm store, and XDG config/cache/data/state away from /home/dev
# (where the base image pins HOME=/home/dev, NPM_CONFIG_CACHE=/home/dev/.npm, and
# /home/dev/.config/pnpm/rc store-dir=/home/dev/.cache/pnpm-store) to 1777 /tmp directories
# so arbitrary non-root --user UID:GID builds work without EACCES.
ENV PATH="/home/dev/.local/share/mise/installs/node/24.10.0/bin:${PATH}" \
    COREPACK_HOME="/tmp/corepack" \
    NPM_CONFIG_CACHE="/tmp/npm-cache" \
    npm_config_store_dir="/tmp/pnpm-store" \
    pnpm_config_store_dir="/tmp/pnpm-store" \
    XDG_CACHE_HOME="/tmp/xdg-cache" \
    XDG_CONFIG_HOME="/tmp/xdg-config" \
    XDG_DATA_HOME="/tmp/xdg-data" \
    XDG_STATE_HOME="/tmp/xdg-state"

RUN chmod 0755 /home/dev \
    && rm -f /home/dev/.config/pnpm/rc /home/dev/.npmrc \
    && install -d -m 1777 \
      /tmp/corepack \
      /tmp/npm-cache \
      /tmp/pnpm-store \
      /tmp/xdg-cache \
      /tmp/xdg-config \
      /tmp/xdg-data \
      /tmp/xdg-state \
      /home/dev/.npm \
      /home/dev/.cache/pnpm-store \
    && chmod -R a+rwX /home/dev/.npm /home/dev/.cache/pnpm-store

WORKDIR /app
USER 10001:10001
CMD ["node", "infra/sandbox/web.mjs"]
