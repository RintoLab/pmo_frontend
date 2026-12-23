FROM gitea.kenton.wang/rinto/node@sha256:0fb0869210bff943c4f72e66bdeac3ef7552ee0870f0191c0cad4e458f123961 AS build
WORKDIR /app
RUN chown node:node /app
USER node
COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml .pnpmfile.cjs ./
RUN corepack pnpm@11.18.0 install --frozen-lockfile
COPY index.html tsconfig.json vite.config.ts ./
COPY src/ src/
COPY --chown=node:node public/ public/
RUN corepack pnpm@11.18.0 run build

FROM nginx:stable-alpine@sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3
COPY --from=build /app/dist /usr/share/nginx/html
COPY src/runtime-config.mjs infra/release/nginx/write-config.mjs /opt/pmo/
COPY --chmod=755 infra/release/nginx/40-browser-config.sh /docker-entrypoint.d/
# Share the native origin's REST, WebSocket, SPA and cache rules.
COPY infra/release/nginx/compose-upstream.conf /etc/nginx/conf.d/upstream.conf
COPY infra/release/nginx/pmo_frontend.conf.template /tmp/frontend.conf
RUN sed -e 's|__DEPLOY_ROOT__/current|/usr/share/nginx/html|' \
        -e 's|__BACKEND_UPSTREAM__|http://pmo_api|g' \
        /tmp/frontend.conf > /etc/nginx/conf.d/default.conf && rm /tmp/frontend.conf
