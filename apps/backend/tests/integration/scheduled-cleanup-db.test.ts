import { expect, it, vi } from 'vitest'
import type { ScheduledController } from '@cloudflare/workers-types'
import '#/env'
import { withTransaction } from '#/lib/db'
import worker from '#/cloudflare/worker'

vi.mock('cloudflare:node', () => ({ httpServerHandler: vi.fn() }))
const connectionString = process.env.DATABASE_URL ?? ''
const local = /^postgres(?:ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1):55440\/email_cms$/.test(connectionString)

it.skipIf(!local || process.env.RUN_RESEND_DB_TESTS !== 'true')('cleans expired sessions in bounded batches on quarter hours only', async () => {
  const tick = (minute: number) => worker.scheduled({
    scheduledTime: Date.UTC(2026, 11, 15, 4, minute),
  } as ScheduledController, {
    APP_URL: 'https://cms.school.test', BACKEND_CORS_ORIGIN: 'https://cms.school.test',
    SMZ_AUTH_ISSUER: 'https://auth.school.test/api/auth', HYPERDRIVE: { connectionString },
    CMS_SESSION_ENABLED: 'true', CMS_SESSION_SECRET: 'a'.repeat(64), CMS_OIDC_CLIENT_SECRET: 'b'.repeat(32),
    DELIVERY_ENABLED: 'false',
  })
  await withTransaction(async db => {
    await db.query(`
      CREATE TEMP TABLE cms_login_flows ON COMMIT DROP AS
        SELECT i AS state_hash, now() + i * interval '1 minute' AS expires_at
        FROM generate_series(-101, 1) AS i WHERE i <> 0;
      CREATE TEMP TABLE cms_browser_sessions ON COMMIT DROP AS
        SELECT state_hash AS id_hash, expires_at AS remembered_until FROM cms_login_flows;
    `)
    const remaining = async () => (await db.query(`
      SELECT (SELECT count(*)::int FROM cms_login_flows) AS flows,
             (SELECT count(*)::int FROM cms_browser_sessions) AS sessions`)).rows[0]
    await tick(14)
    expect(await remaining()).toEqual({ flows: 102, sessions: 102 })
    await tick(15)
    expect(await remaining()).toEqual({ flows: 2, sessions: 2 })
    await tick(30)
    expect((await db.query('SELECT state_hash FROM cms_login_flows')).rows).toEqual([{ state_hash: 1 }])
    expect((await db.query('SELECT id_hash FROM cms_browser_sessions')).rows).toEqual([{ id_hash: 1 }])
  })
})
