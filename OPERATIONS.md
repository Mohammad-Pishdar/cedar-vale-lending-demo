# Operating Cedar Vale

The public training service uses one Worker with static assets and a dedicated D1 database. The static GitHub Pages site is independent. Both use the same fictional pricing rules. No customer credentials, real financial services or production lender data are required.

## Local checks

Use Node.js 24 and Wrangler 4.92.0 or a reviewed compatible release for Cloudflare operations. No Wrangler install is needed for the in-memory preview. Run `node --test`, review the generated files and exercise the application before deployment.

```sh
node scripts/build.mjs
wrangler deploy --dry-run
wrangler d1 migrations apply cedar-vale-practice --local
wrangler dev --local --ip 127.0.0.1
```

The build reads a fixed list of assets and refuses to ship unrecognised output files. Inspect unexpected files in `dist/` before rebuilding. A local preview should never be exposed outside loopback.

## Authorised deployment

1. Confirm a Workers Free account, an available workers.dev address and spare capacity for requests, D1 and a scheduled cleanup trigger. Check that the rate limit namespace is dedicated to this service. Do not enable a paid plan to resolve quota errors.
2. Sign in with Wrangler. The deployment needs account and user read permissions, Worker scripts write and D1 write. Keep credentials in the provider's credential store. Never commit authentication files.
3. Copy `wrangler.jsonc` to the ignored file `wrangler.local.jsonc`. For a **new installation only**, create a dedicated database with `wrangler d1 create cedar-vale-practice --location oc --update-config false`. For an existing installation use the existing database. Set `database_id` on its `DB` binding in the local copy. Review any configuration changes against the tracked template.
4. Review pending migrations, keep the prior deployed version available and apply only backwards-compatible schema changes. Confirm the account and database before each remote operation.

```sh
wrangler d1 migrations list cedar-vale-practice --remote --config wrangler.local.jsonc
wrangler d1 migrations apply cedar-vale-practice --remote --config wrangler.local.jsonc
wrangler deploy --dry-run --config wrangler.local.jsonc
wrangler deploy --config wrangler.local.jsonc
```

5. Verify the HTTPS origin, health, contract, a sample decision, replay and second-session isolation. Verify the static browser simulation still works independently. Update its link and the documented host if the deployment moves. An error, HTML challenge or unexpected redirect is a failed check. Stop and investigate.

## Isolation and capacity

- Service sessions expire after 30 minutes measured from the first quote. Access checks enforce expiry immediately. A scheduled job removes at most 1,000 expired records every 15 minutes. Deletion can lag under load or during outages. Provider logs, recovery copies and platform retention are separate.
- Only a digest of the random session cookie and retry key is stored with each synthetic record. The HTTPS cookie uses `HttpOnly`, `Secure`, `SameSite=Strict` and `Path=/`. Do not record cookies, request bodies or response bodies in logs.
- The bound limiter targets 180 API requests per connecting address per minute per location. Counts can differ across locations. Sessions allow eight quotes. Payloads are limited to 4,096 bytes. Public clock controls and arbitrary XML parsing are unavailable.
- Rate limits and [Workers quotas](https://developers.cloudflare.com/workers/platform/limits/) do not guarantee availability. [D1 quotas](https://developers.cloudflare.com/d1/platform/pricing/) are shared across the account. Keep performance runs and CI local. Honour 429 responses and stop when the service is unavailable. Disable this Worker's public route if abuse threatens other applications.
- Do not send real personal information even for negative tests. Logs and downloads must use synthetic examples only. Diagnostic output must never include the session value or account tokens.

## Recovery

Review the prior known-good deployment and its schema compatibility before using [Worker rollback](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/). A code rollback leaves database changes in place. Prefer a forward-compatible repair. Do not restore old session data just to recover a demo. If the connected host is unavailable, users may deliberately choose the separate static simulator or start a fresh local preview. Label those results according to their actual target.
