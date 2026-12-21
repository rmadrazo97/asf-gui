// The kit's two deploy-on-merge workflows, copied verbatim from the factory repo at commit 179b1763
// (packs/kit/ci/deploy/, factory pull request #265). They name a secret and hold none, and carry no account, project
// or domain, so they are safe in this public repo. The console only puts them in a GitHub link and a Copy box; it
// never sees the secret. Copy them again when the kit changes (deploy.test.ts checks the shape the factory reads).

/** The factory commit the templates were copied from. */
export const TEMPLATES_COMMIT = '179b1763'

/** packs/kit/ci/deploy/cloudflare-workers.yml */
export const CLOUDFLARE_WORKERS_YML = `# deploy: put each merge to the default branch live on Cloudflare Workers (ship v1). Client-owned:
# a person commits it, the factory never writes under .github/ and never runs it.
#
# Copy into the app repo:
#   deploy/cloudflare-workers.yml -> .github/workflows/deploy.yml
#
# The factory reads the check named \`deploy\` on the merge commit. Keep the job name.
# Set up once, before merging this file:
# - An environment \`production\`, deployment branches: the default branch only, holding the secret
#   CLOUDFLARE_API_TOKEN (a token for this Worker only). Without it the job fails; it never skips.
# - The account and routes stay in the app's wrangler config. Change \`main\` below if the default
#   branch has another name, and the Install or Test step if
#   the app installs or tests another way.
name: deploy

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: deploy
  cancel-in-progress: false

jobs:
  deploy:
    name: deploy
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    environment: production
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0
        with:
          node-version: "24"
      - name: Install
        run: |
          if [ -f pnpm-lock.yaml ]; then corepack enable && pnpm install --frozen-lockfile
          elif [ -f package-lock.json ]; then npm ci; fi
      - name: Test
        run: npm test
      - name: Deploy
        env:
          CLOUDFLARE_API_TOKEN: \${{ secrets.CLOUDFLARE_API_TOKEN }}
        run: |
          set -euo pipefail
          : "\${CLOUDFLARE_API_TOKEN:?CLOUDFLARE_API_TOKEN is not set in the environment production}"
          npx --yes wrangler@4.176.0 deploy
`

/** packs/kit/ci/deploy/deploy-hook.yml */
export const DEPLOY_HOOK_YML = `# deploy: put each merge to the default branch live through the host's deploy hook (Render, Vercel,
# Netlify) (ship v1). Client-owned: a person commits it, the factory never writes under .github/
# and never runs it.
#
# Copy into the app repo:
#   deploy/deploy-hook.yml -> .github/workflows/deploy.yml
#
# The factory reads the check named \`deploy\` on the merge commit. Keep the job name.
# Set up once, before merging this file:
# - An environment \`production\`, deployment branches: the default branch only, holding the secret
#   DEPLOY_HOOK_URL (the host's deploy hook URL). Without it the job fails; it never skips.
# - Turn off the host's own deploy on push, so only this job deploys. Change \`main\` below if the
#   default branch has another name, and the Install or Test step if
#   the app installs or tests another way.
# The job is green when the host accepts the hook; the host then builds on its own.
name: deploy

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

concurrency:
  group: deploy
  cancel-in-progress: false

jobs:
  deploy:
    name: deploy
    runs-on: ubuntu-24.04
    timeout-minutes: 15
    environment: production
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - uses: actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0
        with:
          node-version: "24"
      - name: Install
        run: |
          if [ -f pnpm-lock.yaml ]; then corepack enable && pnpm install --frozen-lockfile
          elif [ -f package-lock.json ]; then npm ci; fi
      - name: Test
        run: npm test
      - name: Deploy
        env:
          DEPLOY_HOOK_URL: \${{ secrets.DEPLOY_HOOK_URL }}
        run: |
          set -euo pipefail
          : "\${DEPLOY_HOOK_URL:?DEPLOY_HOOK_URL is not set in the environment production}"
          curl --fail --silent --show-error --max-time 60 -o /dev/null -X POST "$DEPLOY_HOOK_URL"
`
