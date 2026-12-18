# Fly.io image for the single-container self-host (see deploy/docker/).
# Unlike deploy/docker/Dockerfile, the app is built here, at image build time,
# so a machine starts in seconds instead of rebuilding on every boot.
FROM node:22

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH

WORKDIR /app

RUN corepack enable && corepack prepare pnpm@10.30.1 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
RUN pnpm install --frozen-lockfile

COPY . .

# Build-relevant env (the same prefixes deploy/docker/docker-entrypoint.sh
# fingerprints). Keep these here, not in fly.toml, so the fingerprint written
# below matches at runtime and the entrypoint reuses this build.
ENV VITE_OPENSEO_LEGACY_DOCKER=true \
    VITE_SHOW_DEVTOOLS=false \
    AUTH_MODE=password

# `pnpm run build` without its final tsc --noEmit: CI already type-checks,
# and the image only needs the bundles.
RUN pnpm build:report-widgets && pnpm exec vite build && \
    env | grep -E '^(VITE_|AUTH_MODE|BYPASS_EMAIL_VERIFICATION|POSTHOG_PUBLIC_KEY|POSTHOG_HOST|TURNSTILE_SITE_KEY|POSTHOG_SOURCEMAPS)' | sort | sha256sum | cut -d' ' -f1 | tr -d '\n' > dist/.openseo-build-env

EXPOSE 3001

CMD ["sh", "deploy/docker/docker-entrypoint.sh"]
