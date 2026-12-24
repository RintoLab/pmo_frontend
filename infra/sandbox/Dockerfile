ARG NODE_IMAGE=gitea.kenton.wang/rinto/sandbox-node-24-10:latest
FROM ${NODE_IMAGE}

USER root

# Use the pinned Node toolchain directly instead of worktree-dependent mise shims,
# and keep cache directories world-writable so arbitrary --user UID:GID builds work.
ENV PATH="/home/dev/.local/share/mise/installs/node/24.10.0/bin:${PATH}" \
    COREPACK_HOME="/tmp/corepack" \
    XDG_CACHE_HOME="/tmp/xdg-cache"

RUN chmod 0755 /home/dev \
    && install -d -m 1777 /tmp/corepack /tmp/xdg-cache

WORKDIR /app
USER 10001:10001
CMD ["node", "infra/sandbox/web.mjs"]
