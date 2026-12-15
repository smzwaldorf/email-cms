import { randomUUID } from 'node:crypto'
import { parseHTML } from 'linkedom'
import { afterEach, expect, it, vi } from 'vitest'
import '#/env'
import { withTransaction } from '#/lib/db'
import { analyticsAggregator } from '#/services/analyticsAggregator'
import { from } from '#/lib/query'
import { adminService } from '#/services/adminService'
import { withIdentityDirectory, type IdentityContext } from '#/services/identityDirectory'
import { newsletterDeliveryService as delivery } from '#/services/newsletterDeliveryService'
import { emailTrackingEndpointService as tracking } from '#/services/emailTrackingEndpointService'
import { readerService } from '#/services/readerService'
import { recordReaderEvent } from '#/services/readerTrackingService'

vi.mock('#/session/http', () => ({ deliveryIdentityForSessionHash: async () => identity }))
const newsletterId = randomUUID()
const parentId = randomUUID()
const email = 'guardian@example.test'
const families = [randomUUID(), randomUUID()]
const classes = ['A', 'B']
const identity: IdentityContext = {
  sessionId: 'fixture',
  directory: async () => ({
    people: [...classes.map(id => ({ id, kind: 'student' as const, displayName: id })),
      { id: parentId, kind: 'adult', displayName: 'Parent' }],
    families: families.map(id => ({ id, code: id, displayName: id })),
    classes: classes.map(id => ({ id, code: id, displayName: id })),
    familyMemberships: families.flatMap((familyId, i) => [
      { familyId, personId: classes[i], relationship: 'child' as const },
      { familyId, personId: parentId, relationship: 'guardian' as const },
    ]),
    classMemberships: classes.map(id => ({ classId: id, personId: id, relationship: 'student' })),
  }),
  contacts: async () => [{
    personId: parentId, email, displayName: 'Parent',
    families: families.map((familyId, i) => ({ familyId, familyCode: familyId, classIds: [classes[i]], classCodes: [classes[i]] })),
  }],
}
const local = /^postgres(?:ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1):55440\/email_cms$/.test(process.env.DATABASE_URL ?? '')
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

const databaseTest = it.skipIf(!local || process.env.RUN_RESEND_DB_TESTS !== 'true')

databaseTest('publishes, merges, delivers and tracks one parent journey across two families', async () => {
  const send = vi.fn(async (_url: string, _options: RequestInit) => Response.json({ id: 'resend-fixture' }))
  vi.stubGlobal('fetch', send)
  vi.stubEnv('DELIVERY_ENABLED', 'true')
  vi.stubEnv('NEWSLETTER_TEST_RECIPIENTS', email)
  vi.stubEnv('RESEND_API_KEY', 'fixture')
  vi.stubEnv('RESEND_FROM_EMAIL', 'school@example.test')
  vi.stubEnv('JWT_SECRET', 'test-only-journey-secret')
  vi.stubEnv('APP_URL', 'https://school.example.test')
  const rollback = new Error('rollback synthetic newsletter')
  await withIdentityDirectory(identity, () => withTransaction(async db => {
    await db.query("INSERT INTO newsletters(id, title, release_date) VALUES ($1,'School news',CURRENT_DATE)", [newsletterId])
    const articles = [randomUUID(), randomUUID(), randomUUID()]
    for (const [i, id] of articles.entries()) {
      const title = ['General', 'A only', 'B only'][i]
      await db.query(`INSERT INTO articles(id, title, content, short_id, visibility_type, restricted_to_classes)
        VALUES ($1,$2,$3,$4,$5,$6)`, [id, title, '<p>' + title + '</p>', id.slice(0, 8),
        i === 1 ? 'class_restricted' : 'public', i === 1 ? '["A"]' : null])
      await db.query(`INSERT INTO newsletter_articles(newsletter_id,article_id,article_order,targeting_mode,target_class_ids)
        VALUES ($1,$2,$3,$4,$5)`, [newsletterId, id, i + 1, i === 2 ? 'targeted' : 'shared', i === 2 ? ['B'] : []])
    }
    // Use the built-in layout even when local templates are installed.
    await db.query("CREATE TEMP TABLE email_templates (LIKE public.email_templates) ON COMMIT DROP")
    const preview = await delivery.previewPersonalizationForFamily({ newsletterId, familyId: families[0], directory: await identity.directory() })
    expect(preview.renderedBody).toContain('A only')
    expect(preview.renderedBody).not.toContain('B only')
    const audience = await delivery.previewAudience()
    expect(audience).toMatchObject({ eligibleCount: 2, eligibleRecipientCount: 1 })
    await adminService.publishNewsletterWithDelivery(newsletterId)
    const [batch] = await delivery.listBatchesForNewsletter(newsletterId)
    const done = await delivery.processQueuedBatch(batch.id)
    const [recipient] = await delivery.listBatchRecipients(batch.id)
    expect(recipient.preparedPayload?.renderedBody).toContain('General')
    expect((await delivery.listBatchRecipients(batch.id, false))[0].preparedPayload).toBeNull()
    expect(recipient.preparationFindings).toEqual([])
    expect(recipient.failureReason).toBeNull()
    expect(done).toMatchObject({ state: 'completed', sentRecipients: 1 })
    await delivery.processQueuedBatch(batch.id)
    expect(send).toHaveBeenCalledOnce()
    const { html, to } = JSON.parse(String(send.mock.calls[0][1].body))
    expect(to).toEqual([email])
    const { document } = parseHTML(html)
    const links = Array.from(document.querySelectorAll('a'))
    expect(links.map(link => link.textContent).sort()).toEqual(['A only', 'B only', 'General'])
    const click = new URL(links.find(a => a.textContent === 'A only')!.getAttribute('href')!)
    const pixel = new URL(document.querySelector('img[src*="/api/tracking/pixel"]')!.getAttribute('src')!)
    await tracking.handlePixel(pixel.searchParams.get('t'), {})
    expect(click.pathname).toBe('/api/tracking/click')
    expect(click.searchParams.get('url')).toContain('/newsletter/')
    const response = await tracking.handleClick(click.searchParams.get('t'), click.searchParams.get('url'), {})
    expect(response).toMatchObject({ status: 302 })
    const target = new URL(response.redirectUrl!)
    expect(target.pathname).toBe('/newsletter/' + newsletterId + '/' + articles[1].slice(0, 8))
    const viewer = { id: parentId, email, displayName: 'Parent', roles: ['parent'], role: 'parent' as const, parentClassIds: classes, teacherClassIds: [] }
    const bundle = await readerService.getWeekBundle(newsletterId, viewer)
    expect(bundle.articles.map(row => row.id)).toEqual(articles)
    const other = { ...viewer, parentClassIds: ['C'] }
    expect((await readerService.getWeekBundle(newsletterId, other)).articles.map(row => row.id)).toEqual([articles[0]])
    for (const id of articles.slice(1)) {
      expect((await readerService.getReaderArticle(id, newsletterId, viewer)).id).toBe(id)
      await expect(readerService.getReaderArticle(id, newsletterId, other)).rejects.toMatchObject({ status: 404 })
      await expect(readerService.getReaderArticle(id, undefined, other)).rejects.toMatchObject({ status: 404 })
    }
    const journey = target.searchParams.get('jc')
    await recordReaderEvent({ event_type: 'page_view', newsletter_id: newsletterId, article_id: articles[1],
      session_id: randomUUID(), metadata: { journey_correlation_id: journey } }, viewer)
    const events = await db.query("SELECT event_type FROM analytics_events WHERE newsletter_id=$1 AND metadata->>'journey_correlation_id'=$2", [newsletterId, journey])
    expect(events.rows.map(row => row.event_type).sort()).toEqual(['email_open', 'link_click', 'page_view'])
    expect(await analyticsAggregator.getNewsletterMetrics(newsletterId, 'A', 'cms')).toMatchObject({
      sentRecipients: 1, openRate: 100, clickRate: 100, totalViews: 1,
    })
    const projected = await from('newsletter_delivery_batch_recipients').update({ send_status: 'sent' })
      .eq('id', recipient.id).select('id').single()
    expect(projected.data).toEqual({ id: recipient.id })
    throw rollback
  })).catch(error => { if (error !== rollback) throw error })
})

databaseTest('bounds class and school trend queries across twelve editions and keeps recipient counts separate', async () => {
  const rollback = new Error('rollback synthetic trends')
  await withIdentityDirectory(identity, () => withTransaction(async db => {
    // Shadow local history so the trend always selects the same twelve editions.
    for (const table of ['newsletters', 'newsletter_delivery_batches', 'newsletter_delivery_batch_recipients', 'analytics_events']) {
      await db.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS) ON COMMIT DROP`)
    }
    await db.query(`INSERT INTO newsletters (week_number, release_date)
      SELECT '2026-W' || lpad(i::text, 2, '0'), CURRENT_DATE + i FROM generate_series(1,12) AS i`)
    await db.query(`INSERT INTO newsletter_delivery_batches (newsletter_id, pinned_newsletter_revision_id)
      SELECT id, 'revision' FROM newsletters`)
    await db.query(`INSERT INTO newsletter_delivery_batch_recipients
      (batch_id, family_id, parent_id, send_status, journey_correlation_id)
      SELECT id, $1, parent, 'sent', gen_random_uuid()::text FROM newsletter_delivery_batches
      CROSS JOIN (VALUES ($2::uuid), (gen_random_uuid())) AS audience(parent)`, [families[0], parentId])
    await db.query(`INSERT INTO analytics_events (newsletter_id, user_id, event_type, metadata)
      SELECT id, $1, 'email_open', '{"source":"email_open"}' FROM newsletters WHERE week_number = '2026-W01'`, [parentId])

    const queries = vi.spyOn(db, 'query')
    try {
      const school = await analyticsAggregator.getTrendStats(12, undefined, 'cms')
      expect(school).toHaveLength(12)
      expect(school[0]).toMatchObject({ name: '2026-W01', openRate: 50 })
      expect(queries.mock.calls.length).toBeLessThanOrEqual(8)
      queries.mockClear()
      const scoped = await analyticsAggregator.getTrendStats(12, 'A', 'cms')
      expect(scoped[0]).toMatchObject({ name: '2026-W01', openRate: 100 })
      expect(scoped[11]).toMatchObject({ name: '2026-W12', openRate: 0 })
      expect(queries.mock.calls.length).toBeLessThanOrEqual(9)
    } finally { queries.mockRestore() }
    throw rollback
  })).catch(error => { if (error !== rollback) throw error })
})
