export type EmailPlatformProvider = 'kit'
export type EmailPlatformJobType = 'reconcile_subscriber'

export type EmailPlatformWebhookStatus =
  | 'received'
  | 'processing'
  | 'retryable'
  | 'processed'
  | 'unresolved'
  | 'failed'
  | 'dead_lettered'

export type NewsletterSubscriptionStatus =
  | 'pending'
  | 'subscribed'
  | 'unsubscribed'
  | 'bounced'
  | 'complained'

export interface EmailPlatformConfig {
  provider: EmailPlatformProvider
  webhookSecret: string
  webhookSecretHeader: string
  maxAttempts: number
  initialRetryDelayMs: number
  maxRetryDelayMs: number
  reconciliationBatchSize: number
}

export interface EmailPlatformWebhookVerificationResult {
  isValid: boolean
  failureReason?: string
}

export interface EmailPlatformWebhookEnvelope {
  eventType: string
  providerEventId: string
  occurredAt?: string
  payloadHash: string
  payload: Record<string, unknown>
  subscriber: {
    externalSubscriberId?: string
    emailAddress?: string
    state?: string
    fields?: Record<string, string>
  }
}

export interface RetryPlan {
  attemptCount: number
  nextRetryAt: string | null
  shouldRetry: boolean
  terminalStatus: EmailPlatformWebhookStatus
}

export interface OperationalMetricSummary {
  processed: number
  succeeded: number
  retried: number
  failed: number
  deadLettered: number
}

export class EmailPlatformError extends Error {
  readonly code: string
  readonly retryable: boolean
  readonly statusCode?: number
  readonly context?: Record<string, unknown>

  constructor(
    message: string,
    options: {
      code: string
      retryable?: boolean
      statusCode?: number
      context?: Record<string, unknown>
    },
  ) {
    super(message)
    this.name = 'EmailPlatformError'
    this.code = options.code
    this.retryable = options.retryable ?? false
    this.statusCode = options.statusCode
    this.context = options.context
  }
}

export class EmailPlatformConfigurationError extends EmailPlatformError {
  constructor(message: string, context?: Record<string, unknown>) {
    super(message, {
      code: 'email_platform_configuration_error',
      retryable: false,
      context,
    })
    this.name = 'EmailPlatformConfigurationError'
  }
}
