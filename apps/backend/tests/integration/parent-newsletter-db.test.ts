import { randomUUID } from 'node:crypto'
import { parseHTML } from 'linkedom'
import { afterEach, expect, it, vi } from 'vitest'
import '#/env'
import { withTransaction } from '#/lib/db'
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
    people: classes.map(id => ({ id, kind: 'student', displayName: id })),
    families: families.map(id => ({ id, code: id, displayName: id })),
    classes: classes.map(id => ({ id, code: id, displayName: id })),
    familyMemberships: families.map((familyId, i) => ({ familyId, personId: classes[i], relationship: 'child' })),
    classMemberships: classes.map(id => ({ classId: id, personId: id, relationship: 'student' })),
  }),
  contacts: async () => [{
    personId: parentId, email, displayName: 'Parent',
    families: families.map((familyId, i) => ({ familyId, familyCode: familyId, classIds: [classes[i]], classCodes: [classes[i]] })),
  }],
}
const local = /^postgres(?:ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1):55440\/email_cms$/.test(process.env.DATABASE_URL ?? '')
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs() })

it.skipIf(!local || process.env.RUN_RESEND_DB_TESTS !== 'true')('publishes, merges, delivers and tracks one parent journey across two families', async () => {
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
    throw rollback
  })).catch(error => { if (error !== rollback) throw error })
})
