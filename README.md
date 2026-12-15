# Email CMS

For a controlled author-to-reader rehearsal, see the [two-family demo guide](docs/DEMO-NEWSLETTER.md). For confirmed email delivery metrics, see the [Resend webhook guide](docs/RESEND-WEBHOOKS.md).

React/TypeScript newsletter CMS with a Node backend, PostgreSQL and a separate delivery worker. SMZ Auth owns login eligibility, roles and school-directory relationships. CMS enforces action permissions and owns content and email delivery.

The backend has separate Node HTTP, Node delivery-worker and Cloudflare Worker entrypoints. Importing application modules starts no listener or delivery.

Start with the [local environment example](config/local.env.example) and the [contributor guide](CLAUDE.md). Production uses backend sessions with the confidential `email-cms-server` client; the local example starts in public-client compatibility mode.

```bash
npm install
npm run build -w @email-cms/shared
# For a new setup only; preserve an existing .env.local:
cp -n config/local.env.example .env.local
# Set the existing local DATABASE_URL and configure optional email-cms admission in SMZ Auth.
npm run backend:dev
# In another terminal:
npm run dev
```

CMS defaults to localhost:5173; backend to :8787; central Auth to :3000. The example local CMS database is on :55440. Do not launch another application on the same frontend port; any alternate origin needs matching CORS and OIDC registration. Local example delivery is disabled. Generated Cloudflare production configuration enables scheduled delivery, so verify its effective settings and audience before publishing.

```bash
npm run lint
npm run test -w @email-cms/backend
npm run test -w @email-cms/frontend
npm run build
```

Build and test results verify the checkout, not live login, hosted migrations, inbox receipt or reader access. Verify those separately in the target environment.

The [Cloudflare workflow](.github/workflows/cloudflare.yml) validates pull requests and deploys on pushes to `main`. It provisions the CMS session, Resend sending and tracking secrets, applies additive migrations, then deploys Worker and Pages. Resend webhook registration and its signing secret are separate activation steps.

Authoritative runtime code lives under `apps/frontend`, `apps/backend`, and `packages/shared`. Resend sends newsletters; Identity login emails also use Resend. Kit's inbound subscription webhook is retained for previously linked families. It needs only the webhook secret. Historical Kit fields remain in PostgreSQL.

## What publishing means

Preview shows one selected family. Delivery groups eligible families by Auth parent ID, so a parent in two selected families receives one message with both sets of class articles. Family counts can differ from email counts. An article must pass both its own visibility rules and the newsletter placement. Current Auth permissions still apply when reading it later.

Publishing queues work. A recipient marked `sent` has a Resend email ID. Only a provider delivery event confirms delivery. If processing stops at `handoff_pending`, reconcile that recipient with Resend before retrying. A manual resend creates a new batch and can send another copy to people already served.

To exercise publication, personalized HTML, signed links, reader permissions and analytics against a disposable local database with the current schema, set `DATABASE_URL` to the local `email_cms` database on port 55440 and run the following. The journey test rolls back its records and stubs Auth and the outbound HTTP request.

```bash
RUN_RESEND_DB_TESTS=true npm run test -w @email-cms/backend -- parent-newsletter-db resend-webhook-db scheduled-cleanup-db
```

### Database maintenance

The delivery worker checks for queued mail every minute. At quarter hours it also removes up to 100 expired login flows and 100 expired sessions using the same pool. Session reads enforce expiry immediately.

Fresh databases omit the two retired Kit merge indexes. For existing databases, check the last statistics reset and observe index usage through a representative newsletter cycle in each environment. The optional [index cleanup](db/maintenance/retire-kit-indexes.sql) runs separately from deployment and aborts if either index has recorded scans. It retains all recipient history.

```sql
SELECT d.stats_reset, i.indexrelname, i.idx_scan, pg_size_pretty(pg_relation_size(i.indexrelid)) AS size
FROM pg_stat_user_indexes i CROSS JOIN pg_stat_database d
WHERE d.datname = current_database() AND i.schemaname = 'public'
  AND i.relname = 'newsletter_delivery_batch_recipients'
  AND i.indexrelname IN ('idx_delivery_recipients_kit_merge_fingerprint', 'idx_delivery_recipients_kit_merge_status');
```

## Repeatable newsletter demo

See [the two-family demo guide](docs/DEMO-NEWSLETTER.md) for insert-only synthetic seeds and the Resend inbox test. `npm run seed:demo` prints a plan; `--check` rehearses with rollback and `--apply` writes only a new fixture.

Images and audio use private Cloudflare R2 with separate development/staging and production buckets. See [media storage setup and database tracking](docs/MEDIA-STORAGE.md).
