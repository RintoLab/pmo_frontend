FROM gitea.kenton.wang/rinto/sandbox-node-24-10@sha256:f2a377c653b943b5e15668d35ae60479a6109a786b1baf70caea790c979a14a4

# Use the pinned toolchain directly, not mise's worktree-dependent shims.
ENV PATH="/home/dev/.local/share/mise/installs/node/24.10.0/bin:${PATH}"
WORKDIR /app
USER 10001:10001
CMD ["node", "infra/sandbox/web.mjs"]
