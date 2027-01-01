FROM gitea.kenton.wang/rinto/node@sha256:0fb0869210bff943c4f72e66bdeac3ef7552ee0870f0191c0cad4e458f123961
WORKDIR /app
RUN chown node:node /app
USER node
# Only older checkouts with a pnpmfileChecksum need their own hook.
COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cj[s] ./
RUN corepack pnpm@11.18.0 install --frozen-lockfile
COPY --chown=node:node index.html tsconfig.json vite.config.ts ./
COPY --chown=node:node src/ ./src/
COPY --chown=node:node public/ ./public/
COPY --chown=node:node scripts/ ./scripts/
CMD ["sh", "-ec", "if [ -f scripts/generate-runtime-config.mjs ]; then node scripts/generate-runtime-config.mjs --mode development; fi; exec node node_modules/vite/bin/vite.js --host 0.0.0.0 --port 5173 --strictPort"]
