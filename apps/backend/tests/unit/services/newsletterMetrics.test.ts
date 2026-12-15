import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCmsMemoryStore } from '../../helpers/cmsMemoryStore'
const holder = vi.hoisted(() => ({ store: null as ReturnType<typeof createCmsMemoryStore> | null }))
vi.mock('#/lib/supabase', () => ({ getSupabaseClient: () => ({ from: holder.store!.from }) }))
import { analyticsAggregator } from '#/services/analyticsAggregator'
beforeEach(() => { holder.store = createCmsMemoryStore(); vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }) })
afterEach(() => vi.useRealTimers())
describe('newsletter rates use Resend delivery confirmations', () => {
  it('deduplicates recipients and uses only Resend opens, clicks, and deliveries', async () => {
    holder.store!.rows('newsletter_delivery_batches').push({ id: 'b1', newsletter_id: 'n1' }, { id: 'b2', newsletter_id: 'n1' })
    holder.store!.rows('newsletter_delivery_batch_recipients').push(
      { batch_id: 'b1', parent_id: 'p1', send_status: 'sent' }, { batch_id: 'b1', parent_id: 'p2', send_status: 'sent' },
      { batch_id: 'b2', parent_id: 'p1', send_status: 'sent' }, { batch_id: 'b1', parent_id: 'p4', send_status: 'sent' }, { batch_id: 'b1', parent_id: 'p3', send_status: 'failed' })
    holder.store!.rows('analytics_events').push(
      { newsletter_id: 'n1', user_id: 'p1', event_type: 'email_open', metadata: { source: 'resend' } },
      { newsletter_id: 'n1', user_id: 'p2', event_type: 'email_open', metadata: { qualification: 'automated_or_proxy' } },
      { newsletter_id: 'n1', user_id: 'p1', event_type: 'email_click', metadata: { source: 'resend' } })
    holder.store!.rows('analytics_events').push(
      { newsletter_id: 'n1', user_id: 'p1', event_type: 'email_delivered', metadata: { source: 'resend' } },
      { newsletter_id: 'n1', user_id: 'p2', event_type: 'email_delivered', metadata: { source: 'resend' } },
      { newsletter_id: 'n1', user_id: 'p1', event_type: 'email_delivered', metadata: { source: 'resend' } },
      { newsletter_id: 'other', user_id: 'p3', event_type: 'email_delivered', metadata: { source: 'resend' } },
      { newsletter_id: 'n1', user_id: 'p1', event_type: 'email_open', metadata: { source: 'resend' } },
      { newsletter_id: 'n1', user_id: 'p2', event_type: 'link_click', metadata: {} })
    expect(await analyticsAggregator.getNewsletterMetrics('n1')).toMatchObject({ openRate: 50, clickRate: 50, uniqueOpenCount: 1, uniqueClickCount: 1, deliveredRecipients: 2, sentRecipients: 3 })
  })
  it('handles opens arriving before delivery confirmations', async () => {
    holder.store!.rows('analytics_events').push({ newsletter_id: 'n1', user_id: 'p1', event_type: 'email_open', metadata: { source: 'resend' } })
    expect(await analyticsAggregator.getNewsletterMetrics('n1')).toMatchObject({ emailMetricsAvailable: false, openRate: 0 })
    holder.store!.rows('analytics_events').push({ newsletter_id: 'n1', user_id: 'p1', event_type: 'email_delivered', metadata: { source: 'resend' } })
    expect(await analyticsAggregator.getNewsletterMetrics('n1')).toMatchObject({ emailMetricsAvailable: true, openRate: 100 })
  })
  it('does not invent a denominator when no send records exist', async () => {
    holder.store!.rows('analytics_events').push({ newsletter_id: 'n1', user_id: 'p1', event_type: 'email_open', metadata: { source: 'resend' } })
    expect(await analyticsAggregator.getNewsletterMetrics('n1')).toMatchObject({ openRate: 0, clickRate: 0 })
  })
})

describe('CMS newsletter engagement', () => {
  it('counts proxy pixel loads and email-link clicks once per sent recipient without mixing sources', async () => {
    holder.store!.rows('newsletter_delivery_batches').push({ id: 'b1', newsletter_id: 'n1' })
    holder.store!.rows('newsletter_delivery_batch_recipients').push(
      { batch_id: 'b1', parent_id: 'p1', send_status: 'sent' },
      { batch_id: 'b1', parent_id: 'p2', send_status: 'sent' },
      { batch_id: 'b1', parent_id: 'p1', send_status: 'sent' },
      { batch_id: 'b1', parent_id: 'p3', send_status: 'failed' })
    holder.store!.rows('analytics_events').push(
      { newsletter_id: 'n1', user_id: 'p1', event_type: 'email_open', metadata: { source: 'email_open', qualification: 'automated_or_proxy' } },
      { newsletter_id: 'n1', user_id: 'p1', event_type: 'email_open', metadata: { source: 'email_open' } },
      { newsletter_id: 'n1', user_id: 'p2', event_type: 'email_open', metadata: { source: 'resend' } },
      { newsletter_id: 'n1', user_id: 'p3', event_type: 'email_open', metadata: { source: 'email_open' } },
      { newsletter_id: 'other', user_id: 'p2', event_type: 'email_open', metadata: { source: 'email_open' } },
      { newsletter_id: 'n1', user_id: 'p1', event_type: 'link_click', metadata: { source: 'email_click' } },
      { newsletter_id: 'n1', user_id: 'p1', event_type: 'link_click', metadata: { source: 'email_click' } },
      { newsletter_id: 'n1', user_id: 'p2', event_type: 'link_click', metadata: { source: 'reader' } },
      { newsletter_id: 'n1', user_id: 'p2', event_type: 'email_click', metadata: { source: 'resend' } })
    expect(await analyticsAggregator.getNewsletterMetrics('n1', undefined, 'cms')).toMatchObject({ openRate: 50, clickRate: 50, sentRecipients: 2, deliveredRecipients: 0, emailMetricsAvailable: true })
    expect(await analyticsAggregator.getNewsletterMetrics('n1')).toMatchObject({ emailMetricsAvailable: false })
  })
  it('requires sent recipients even when a CMS pixel event exists', async () => {
    holder.store!.rows('analytics_events').push({ newsletter_id: 'n1', user_id: 'p1', event_type: 'email_open', metadata: { source: 'email_open' } })
    expect(await analyticsAggregator.getNewsletterMetrics('n1', undefined, 'cms')).toMatchObject({ openRate: 0, clickRate: 0, emailMetricsAvailable: false })
  })
})

describe('newsletter trends', () => {
  it('keeps missing delivery data unavailable while preserving actual zero engagement', async () => {
    holder.store!.rows('newsletters').push({ id: 'n1', week_number: '2026-W01' }, { id: 'n2', week_number: '2026-W02' })
    holder.store!.rows('analytics_events').push({ newsletter_id: 'n2', user_id: 'p1', event_type: 'email_delivered', metadata: { source: 'resend' } })
    expect(await analyticsAggregator.getTrendStats()).toEqual(expect.arrayContaining([
      { name: '2026-W01', openRate: null, clickRate: null, uniqueOpenCount: null, uniqueClickCount: null, avgTimeSpent: 0 },
      { name: '2026-W02', openRate: 0, clickRate: 0, uniqueOpenCount: 0, uniqueClickCount: 0, avgTimeSpent: 0 },
    ]))
  })
  it('resolves a class once and keeps events and resends separate across twelve editions', async () => {
    const store = holder.store!
    store.rows('newsletters').length = 0
    for (let i = 0; i < 12; i++) {
      const newsletter_id = 'issue-' + i
      store.rows('newsletters').push({ id: newsletter_id, week_number: 'Week ' + i })
      store.rows('newsletter_delivery_batches').push({ id: 'b' + i, newsletter_id })
      store.rows('newsletter_delivery_batch_recipients').push(
        { batch_id: 'b' + i, parent_id: 'p1', send_status: 'sent' },
        { batch_id: 'b' + i, parent_id: 'p2', send_status: 'sent' })
      store.rows('analytics_events').push(
        { newsletter_id, user_id: 'p1', event_type: 'session_end', metadata: { time_spent_seconds: 10 + i } },
        { newsletter_id, user_id: 'p2', event_type: 'session_end', metadata: { time_spent_seconds: 200 } },
        { newsletter_id, user_id: 'p2', event_type: 'email_open', metadata: { source: 'email_open' } })
    }
    store.rows('analytics_events').push({ newsletter_id: 'issue-0', user_id: 'p1', event_type: 'email_open', metadata: { source: 'email_open' } })
    const lookup = vi.spyOn(analyticsAggregator, 'getUsersInClass').mockResolvedValue(['p1'])
    const reads = vi.spyOn(store, 'from')
    try {
      const trend = await analyticsAggregator.getTrendStats(12, 'Class A', 'cms')
      expect(trend).toHaveLength(12)
      expect(trend.find(point => point.name === 'Week 0')).toMatchObject({ openRate: 100, avgTimeSpent: 10 })
      expect(trend.find(point => point.name === 'Week 1')).toMatchObject({ openRate: 0, avgTimeSpent: 11 })
      expect(lookup).toHaveBeenCalledOnce()
      expect(reads.mock.calls.length).toBeLessThanOrEqual(8)
      lookup.mockResolvedValue([])
      const empty = await analyticsAggregator.getTrendStats(12, 'Empty', 'cms')
      expect(empty.every(point => point.openRate === null && point.avgTimeSpent === 0)).toBe(true)
    } finally { lookup.mockRestore() }
  })
  it('uses the selected tracker for every newsletter', async () => {
    holder.store!.rows('newsletters').push({ id: 'n1', week_number: '2026-W01' })
    holder.store!.rows('newsletter_delivery_batches').push({ id: 'b1', newsletter_id: 'n1' })
    holder.store!.rows('newsletter_delivery_batch_recipients').push({ batch_id: 'b1', parent_id: 'p1', send_status: 'sent' })
    holder.store!.rows('analytics_events').push({ newsletter_id: 'n1', user_id: 'p1', event_type: 'email_open', metadata: { source: 'email_open' } })
    expect((await analyticsAggregator.getTrendStats(12, undefined, 'cms'))[0].openRate).toBe(100)
    expect((await analyticsAggregator.getTrendStats())[0].openRate).toBeNull()
  })
})

it('labels special editions without a week number', async () => {
  holder.store!.rows('newsletters').push({ id: 'special', week_number: null, release_date: '2026-09-21T12:00:00Z' })
  expect(await analyticsAggregator.getTrendStats()).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'Edition 2026-09-21' }),
  ]))
})
