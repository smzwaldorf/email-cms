import { afterEach, describe, expect, it, vi } from 'vitest'
import { Pool } from 'pg'
vi.mock('cloudflare:node', () => ({ httpServerHandler: vi.fn() }))
import worker from '#/cloudflare/worker'
import type { Env } from '#/cloudflare/config'
import { NewsletterDeliveryWorker } from '#/worker/deliveryWorker'
import { identityFetch, runtimeEnvironment } from '#/runtime/environment'
const env: Env = {
  HYPERDRIVE: { connectionString: 'postgres://test:test@localhost/smz-cms' },
  SMZ_AUTH_ISSUER: 'https://auth.school.test/api/auth', APP_URL: 'https://cms.school.test', BACKEND_CORS_ORIGIN: 'https://cms.school.test',
  DELIVERY_ENABLED: 'false',
}
afterEach(() => vi.restoreAllMocks())
describe('scheduled delivery activation', () => {
  it('never runs jobs or opens a pool when deployment leaves delivery disabled', async () => {
    const execute = vi.spyOn(NewsletterDeliveryWorker.prototype, 'runOnce')
    const close = vi.spyOn(Pool.prototype, 'end')
    await worker.scheduled({} as ScheduledController, env)
    expect(execute).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
  })
  it('polls every minute and shares one pool with cleanup on quarter hours', async () => {
    const execute = vi.spyOn(NewsletterDeliveryWorker.prototype, 'runOnce').mockResolvedValue(0)
    const sql = vi.spyOn(Pool.prototype, 'query').mockImplementation(vi.fn())
    const close = vi.spyOn(Pool.prototype, 'end')
    const enabled = { ...env, CMS_SESSION_ENABLED: 'true', CMS_SESSION_SECRET: 'a'.repeat(64),
      CMS_OIDC_CLIENT_SECRET: 'b'.repeat(32), DELIVERY_ENABLED: 'true', RESEND_API_KEY: 'fake',
      RESEND_FROM_EMAIL: 'test@example.test', JWT_SECRET: 'fake' }
    for (let minute = 0; minute < 60; minute++) {
      await worker.scheduled({ scheduledTime: Date.UTC(2026, 11, 15, 4, minute) } as ScheduledController, enabled)
      expect(sql).toHaveBeenCalledTimes(2 * (1 + Math.floor(minute / 15)))
    }
    expect(execute).toHaveBeenCalledTimes(60)
    expect(close).toHaveBeenCalledTimes(60)
  })
  it('runs by default and uses the Auth service binding', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('{}'))
    const execute = vi.spyOn(NewsletterDeliveryWorker.prototype, 'runOnce').mockImplementation(async () => {
      expect(runtimeEnvironment().DELIVERY_ENABLED).toBe('true')
      await identityFetch('https://auth.school.test/api/auth/directory')
      return 1
    })
    await worker.scheduled({} as ScheduledController, { ...env, DELIVERY_ENABLED: undefined, SMZ_AUTH: { fetch }, RESEND_API_KEY: 'fake', RESEND_FROM_EMAIL: 'test@example.test', JWT_SECRET: 'fake' })
    expect(execute).toHaveBeenCalledOnce()
    expect(fetch).toHaveBeenCalledOnce()
  })
  it('rejects activation without secrets before executing', async () => {
    const execute = vi.spyOn(NewsletterDeliveryWorker.prototype, 'runOnce')
    await expect(worker.scheduled({} as ScheduledController, { ...env, DELIVERY_ENABLED: 'true' })).rejects.toThrow('Delivery secrets')
    expect(execute).not.toHaveBeenCalled()
  })
  it('closes the invocation pool on executor failure and restores environment', async () => {
    vi.spyOn(NewsletterDeliveryWorker.prototype, 'runOnce').mockImplementation(async () => {
      expect(runtimeEnvironment().APP_URL).toBe(env.APP_URL)
      throw new Error('simulated job failure')
    })
    const close = vi.spyOn(Pool.prototype, 'end')
    await expect(worker.scheduled({} as ScheduledController, { ...env, DELIVERY_ENABLED: 'true', RESEND_API_KEY: 'fake', RESEND_FROM_EMAIL: 'test@example.test', JWT_SECRET: 'fake' })).rejects.toThrow('simulated job failure')
    expect(close).toHaveBeenCalledOnce()
    expect(runtimeEnvironment()).toBe(process.env)
  })
})
