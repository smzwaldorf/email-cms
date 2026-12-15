import { describe, expect, it } from 'vitest'

import { resolveEmailPlatformConfig } from '@/services/emailPlatform/config.ts'

describe('resolveEmailPlatformConfig', () => {
  it('only needs the inbound webhook secret', () => {
    const config = resolveEmailPlatformConfig((key) => {
      const values: Record<string, string> = {
        KIT_WEBHOOK_SECRET: 'shared-secret',
      }

      return values[key]
    })

    expect(config.maxAttempts).toBe(5)
    expect(config.webhookSecretHeader).toBe('x-kit-webhook-secret')
  })

  it('throws a clear error when required secrets are missing', () => {
    expect(() => resolveEmailPlatformConfig(() => undefined)).toThrow(
      /Missing Kit configuration/i,
    )
  })

  it('validates numeric overrides', () => {
    expect(() =>
      resolveEmailPlatformConfig((key) => {
        const values: Record<string, string> = {
          KIT_WEBHOOK_SECRET: 'shared-secret',
          KIT_MAX_ATTEMPTS: '0',
        }

        return values[key]
      }),
    ).toThrow(/KIT_MAX_ATTEMPTS must be a positive integer/i)
  })
})
