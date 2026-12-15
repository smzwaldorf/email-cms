import {
  EmailPlatformConfig,
  EmailPlatformConfigurationError,
} from '../../types/emailPlatform'

type EnvReader = (key: string) => string | undefined

function parsePositiveInt(
  rawValue: string | undefined,
  fallbackValue: number,
  envKey: string,
): number {
  if (!rawValue) {
    return fallbackValue
  }

  const parsedValue = Number.parseInt(rawValue, 10)

  if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
    throw new EmailPlatformConfigurationError(
      `${envKey} must be a positive integer, received "${rawValue}".`,
      { envKey, rawValue },
    )
  }

  return parsedValue
}

export function resolveEmailPlatformConfig(readEnv: EnvReader): EmailPlatformConfig {
  const webhookSecret = readEnv('KIT_WEBHOOK_SECRET')
  if (!webhookSecret) {
    throw new EmailPlatformConfigurationError('Missing Kit configuration: KIT_WEBHOOK_SECRET', { missingKeys: ['KIT_WEBHOOK_SECRET'] })
  }

  return {
    provider: 'kit',
    webhookSecret,
    webhookSecretHeader:
      readEnv('KIT_WEBHOOK_SECRET_HEADER')?.toLowerCase() ?? 'x-kit-webhook-secret',
    maxAttempts: parsePositiveInt(readEnv('KIT_MAX_ATTEMPTS'), 5, 'KIT_MAX_ATTEMPTS'),
    initialRetryDelayMs: parsePositiveInt(
      readEnv('KIT_INITIAL_RETRY_DELAY_MS'),
      60_000,
      'KIT_INITIAL_RETRY_DELAY_MS',
    ),
    maxRetryDelayMs: parsePositiveInt(
      readEnv('KIT_MAX_RETRY_DELAY_MS'),
      3_600_000,
      'KIT_MAX_RETRY_DELAY_MS',
    ),
    reconciliationBatchSize: parsePositiveInt(
      readEnv('KIT_RECONCILIATION_BATCH_SIZE'),
      50,
      'KIT_RECONCILIATION_BATCH_SIZE',
    ),
  }
}
