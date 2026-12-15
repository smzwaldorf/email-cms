import type { SupabaseClient } from '#/lib/supabase'

import type { EmailPlatformWebhookEventRow } from '../../types/database'

import {
  buildOperationalLog,
  buildWebhookEnvelope,
  classifyRetryableError,
  createMetricSummary,
  mapWebhookEventToSubscriptionStatus,
  planRetry,
  shouldApplySubscriptionTransition,
  trackMetricOutcome,
} from './utils'
import { verifyKitWebhookSecret } from './webhook'
import {
  NewsletterSubscriptionStatus,
  EmailPlatformConfig,
  EmailPlatformJobType,
  EmailPlatformWebhookStatus,
} from '../../types/emailPlatform'

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-kit-webhook-secret, x-kit-event-id',
}

/** Supabase service client shape used by this module (tests may use a structural mock). */
export type AdminClientLike = Pick<SupabaseClient, 'from'>

export function buildJsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function getRetryConfig(
  jobOrEvent: { max_attempts?: number | null },
  config: EmailPlatformConfig,
) {
  return {
    maxAttempts: jobOrEvent.max_attempts ?? config.maxAttempts,
    initialRetryDelayMs: config.initialRetryDelayMs,
    maxRetryDelayMs: config.maxRetryDelayMs,
  }
}

async function getMappingForExternalSubscriber(
  adminClient: AdminClientLike,
  externalSubscriberId: string | undefined,
) {
  if (!externalSubscriberId) {
    return null
  }

  const { data, error } = await adminClient
    .from('email_platform_subscriber_mappings')
    .select('*')
    .eq('provider', 'kit')
    .eq('external_subscriber_id', externalSubscriberId)
    .maybeSingle()

  if (error) {
    throw new Error(error.message)
  }

  return data
}

async function upsertMapping(
  adminClient: AdminClientLike,
  mappingInput: Record<string, unknown>,
) {
  const { data, error } = await adminClient
    .from('email_platform_subscriber_mappings')
    .upsert(mappingInput, {
      onConflict: 'provider,family_id',
    })
    .select('*')
    .single()

  if (error) {
    throw new Error(error.message)
  }

  return data
}

async function updateWebhookStatus(
  adminClient: AdminClientLike,
  eventId: string,
  updates: Record<string, unknown>,
) {
  const { error } = await adminClient
    .from('email_platform_webhook_events')
    .update(updates)
    .eq('id', eventId)

  if (error) {
    throw new Error(error.message)
  }
}

export async function enqueueSyncJob(
  adminClient: AdminClientLike,
  jobInput: {
    familyId?: string | null
    mappingId?: string | null
    jobType: EmailPlatformJobType
    enqueueReason: string
    payload: unknown
    payloadFingerprint?: string | null
    mismatchReason?: string | null
  },
) {
  let query = adminClient
    .from('email_platform_sync_jobs')
    .select('id')
    .eq('provider', 'kit')
    .eq('job_type', jobInput.jobType)
    .in('status', ['pending', 'processing', 'retryable'])

  if (jobInput.familyId) {
    query = query.eq('family_id', jobInput.familyId)
  } else {
    query = query.is('family_id', null)
  }

  if (jobInput.payloadFingerprint) {
    query = query.eq('payload_fingerprint', jobInput.payloadFingerprint)
  }

  const { data: existingJobs, error: existingError } = await query.limit(1)

  if (existingError) {
    throw new Error(existingError.message)
  }

  if (existingJobs && existingJobs.length > 0) {
    return existingJobs[0]
  }

  const { data, error } = await adminClient
    .from('email_platform_sync_jobs')
    .insert({
      family_id: jobInput.familyId ?? null,
      mapping_id: jobInput.mappingId ?? null,
      provider: 'kit',
      job_type: jobInput.jobType,
      status: 'pending',
      enqueue_reason: jobInput.enqueueReason,
      payload: jobInput.payload,
      payload_fingerprint: jobInput.payloadFingerprint ?? null,
      mismatch_reason: jobInput.mismatchReason ?? null,
    })
    .select('id')
    .single()

  if (error) {
    throw new Error(error.message)
  }

  return data
}

export async function fetchDueWebhookEvents(
  adminClient: AdminClientLike,
  config: EmailPlatformConfig,
  filters: { eventId?: string; includeUnresolved?: boolean } = {},
) {
  const statuses = filters.includeUnresolved
    ? ['received', 'retryable', 'unresolved']
    : ['received', 'retryable']
  let query = adminClient
    .from('email_platform_webhook_events')
    .select('*')
    .eq('provider', 'kit')
    .in('status', statuses)
    .lte('next_retry_at', new Date().toISOString())
    .order('received_at', { ascending: true })
    .limit(config.reconciliationBatchSize)

  if (filters.eventId) {
    query = query.eq('id', filters.eventId)
  }

  const { data, error } = await query

  if (error) {
    throw new Error(error.message)
  }

  return data ?? []
}

async function markWebhookProcessing(adminClient: AdminClientLike, eventId: string) {
  await updateWebhookStatus(adminClient, eventId, {
    status: 'processing',
    processing_started_at: new Date().toISOString(),
  })
}

async function handleWebhookFailure(
  adminClient: AdminClientLike,
  event: EmailPlatformWebhookEventRow,
  error: unknown,
  config: EmailPlatformConfig,
): Promise<EmailPlatformWebhookStatus> {
  const classifiedError = classifyRetryableError(error)
  const retryPlan = classifiedError.retryable
    ? planRetry(event.attempt_count ?? 0, getRetryConfig(event, config), new Date())
    : {
        attemptCount: (event.attempt_count ?? 0) + 1,
        nextRetryAt: null,
        shouldRetry: false,
        terminalStatus: 'failed' as const,
      }

  const status = retryPlan.shouldRetry ? 'retryable' : retryPlan.terminalStatus

  await updateWebhookStatus(adminClient, event.id, {
    status,
    attempt_count: retryPlan.attemptCount,
    next_retry_at: retryPlan.nextRetryAt ?? new Date().toISOString(),
    dead_lettered_at: status === 'dead_lettered' ? new Date().toISOString() : null,
    last_error_code: classifiedError.code,
    last_error_message: error instanceof Error ? error.message : String(error),
  })

  return status as EmailPlatformWebhookStatus
}

export async function persistWebhookEvent(
  adminClient: AdminClientLike,
  request: Request,
  rawBody: string,
  config: EmailPlatformConfig,
) {
  const verification = verifyKitWebhookSecret(request, config)

  if (!verification.isValid) {
    return {
      accepted: false,
      response: buildJsonResponse(
        {
          error: verification.failureReason,
        },
        401,
      ),
    }
  }

  const payload = JSON.parse(rawBody) as Record<string, unknown>
  const envelope = await buildWebhookEnvelope(
    payload,
    request.headers.get('x-kit-event-id') ?? undefined,
  )

  const insertPayload = {
    provider: 'kit',
    provider_event_id: envelope.providerEventId,
    event_type: envelope.eventType,
    delivery_key: envelope.providerEventId,
    signature_valid: true,
    payload: envelope.payload,
    payload_hash: envelope.payloadHash,
    occurred_at: envelope.occurredAt ?? null,
    status: 'received',
  }

  const { data, error } = await adminClient
    .from('email_platform_webhook_events')
    .insert(insertPayload)
    .select('*')
    .single()

  if (error) {
    if (/duplicate key/i.test(error.message)) {
      const { data: existingEvent, error: existingError } = await adminClient
        .from('email_platform_webhook_events')
        .select('*')
        .eq('provider', 'kit')
        .eq('delivery_key', envelope.providerEventId)
        .single()

      if (existingError) {
        throw new Error(existingError.message)
      }

      return {
        accepted: true,
        duplicate: true,
        event: existingEvent,
        response: buildJsonResponse({
          accepted: true,
          duplicate: true,
          eventId: existingEvent.id,
        }),
      }
    }

    throw new Error(error.message)
  }

  return {
    accepted: true,
    duplicate: false,
    event: data,
    response: buildJsonResponse({
      accepted: true,
      duplicate: false,
      eventId: data.id,
    }),
  }
}

export async function processWebhookEvent(
  adminClient: AdminClientLike,
  event: EmailPlatformWebhookEventRow,
  config: EmailPlatformConfig,
): Promise<EmailPlatformWebhookStatus> {
  await markWebhookProcessing(adminClient, event.id)

  try {
    const envelope = await buildWebhookEnvelope(
      event.payload as Record<string, unknown>,
      event.provider_event_id,
    )
    const mapping = await getMappingForExternalSubscriber(
      adminClient,
      envelope.subscriber.externalSubscriberId,
    )
    // Subscription history is CMS-owned; provider IDs must already be explicitly linked.
    // Never infer family identity from an email address in an incoming webhook.
    const { data: rawPreference, error: preferenceError } = mapping?.family_id
      ? await adminClient.from('newsletter_family_preferences').select('*').eq('family_id', mapping.family_id).maybeSingle()
      : { data: null, error: null }
    if (preferenceError) throw new Error(preferenceError.message)
    const preference = rawPreference as { family_id: string; newsletter_subscription_status: NewsletterSubscriptionStatus; newsletter_subscription_updated_at: string | null } | null
    const family = preference ? { ...preference, id: preference.family_id } : null

    if (!family) {
      await enqueueSyncJob(adminClient, {
        familyId: null,
        mappingId: null,
        jobType: 'reconcile_subscriber',
        enqueueReason: 'unknown_local_subscriber',
        payload: {
          email_address: envelope.subscriber.emailAddress ?? null,
          external_subscriber_id: envelope.subscriber.externalSubscriberId ?? null,
          provider_event_id: envelope.providerEventId,
        },
        payloadFingerprint: event.payload_hash,
        mismatchReason: 'unknown_local_subscriber',
      })

      await updateWebhookStatus(adminClient, event.id, {
        status: 'unresolved',
        unresolved_reason: 'unknown_local_subscriber',
        resolved_family_id: null,
        resolved_mapping_id: null,
        last_error_code: null,
        last_error_message: null,
      })

      return 'unresolved'
    }

    const nextStatus = mapWebhookEventToSubscriptionStatus(
      envelope.eventType,
      envelope.subscriber.state,
    )
    const occurredAt = envelope.occurredAt ?? new Date().toISOString()
    const shouldApply = shouldApplySubscriptionTransition(
      family.newsletter_subscription_updated_at,
      occurredAt,
    )

    if (shouldApply) {
      const familyUpdate: Record<string, unknown> = {
        newsletter_subscription_status: nextStatus,
        newsletter_subscription_source: 'kit_webhook',
        newsletter_subscription_updated_at: occurredAt,
      }

      if (nextStatus === 'subscribed') {
        familyUpdate.newsletter_subscribed_at = occurredAt
      }

      if (nextStatus === 'unsubscribed') {
        familyUpdate.newsletter_unsubscribed_at = occurredAt
      }

      const { error: familyUpdateError } = await adminClient
        .from('newsletter_family_preferences')
        .update(familyUpdate)
        .eq('family_id', family.id)

      if (familyUpdateError) {
        throw new Error(familyUpdateError.message)
      }
    }

    if (mapping) {
      await upsertMapping(adminClient, {
        family_id: family.id,
        provider: 'kit',
        external_identity_key: `family:${family.id}`,
        external_subscriber_id: envelope.subscriber.externalSubscriberId ?? mapping.external_subscriber_id,
        external_email_address: envelope.subscriber.emailAddress ?? mapping.external_email_address ?? null,
        provider_state: envelope.subscriber.state ?? null,
        last_provider_version_marker: event.payload_hash,
        last_reconciled_at: new Date().toISOString(),
        sync_metadata: {
          last_webhook_event_type: envelope.eventType,
          last_webhook_payload_hash: event.payload_hash,
        },
      })
    }

    const { error: auditError } = await adminClient
      .from('email_platform_subscription_audit')
      .insert({
        family_id: family.id,
        provider: 'kit',
        mapping_id: mapping?.id ?? null,
        webhook_event_id: event.id,
        old_status: family.newsletter_subscription_status ?? null,
        new_status: nextStatus,
        source: 'kit_webhook',
        event_type: envelope.eventType,
        occurred_at: occurredAt,
        metadata: {
          applied: shouldApply,
          provider_event_id: envelope.providerEventId,
        },
      })

    if (auditError) {
      throw new Error(auditError.message)
    }

    await updateWebhookStatus(adminClient, event.id, {
      status: 'processed',
      processed_at: new Date().toISOString(),
      resolved_family_id: family.id,
      resolved_mapping_id: mapping?.id ?? null,
      unresolved_reason: null,
      last_error_code: null,
      last_error_message: null,
      metrics: {
        applied_transition: shouldApply,
        next_status: nextStatus,
      },
    })

    return 'processed'
  } catch (error) {
    return await handleWebhookFailure(adminClient, event, error, config)
  }
}

export async function processPendingWebhookEvents(
  adminClient: AdminClientLike,
  config: EmailPlatformConfig,
  filters: { eventId?: string; includeUnresolved?: boolean } = {},
) {
  const events = await fetchDueWebhookEvents(adminClient, config, filters)
  const summary = createMetricSummary()

  for (const event of events) {
    const status = await processWebhookEvent(adminClient, event, config)
    trackMetricOutcome(summary, status)
  }

  console.log(buildOperationalLog('webhook', summary, { total_events: events.length }))

  return {
    eventsProcessed: events.length,
    summary,
  }
}
