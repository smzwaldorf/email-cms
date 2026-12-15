import { describe, expect, it } from 'vitest'

import { emailContentPreparationService } from '@/services/emailContentPreparationService'
import type { PrepareEmailContentInput } from '@/types/emailPreparation'

function createFlowInput(): PrepareEmailContentInput {
  return {
    rulesVersion: 'v1',
    startedAt: '2026-03-22T09:00:00.000Z',
    snapshotCapturedAt: '2026-03-22T09:00:00.000Z',
    classes: [{ id: 'A', className: 'Grade 1A', canonicalSortKey: '01' }],
    newsletter: {
      newsletterId: 'newsletter-1',
      newsletterRevisionId: 'news-rev-1',
      sharedBlocks: [{ blockId: 'shared-1', content: 'Shared content', editorialOrder: 1 }],
      classBlocks: [{ blockId: 'class-A-1', classId: 'A', content: 'Class content', editorialOrder: 1 }],
    },
    template: {
      templateId: 'template-1',
      templateRevisionId: 'tmpl-rev-1',
      subjectTemplate: 'Hello {{guardian.email}}',
      bodyTemplate: 'Family {{family.id}}',
    },
    guardians: [
      {
        guardianId: 'guardian-ready',
        guardianEmail: 'ready@example.com',
        familyId: 'family-ready',
        children: [{ studentId: 'student-1', classId: 'A' }],
      },
      {
        guardianId: 'guardian-warning',
        guardianEmail: 'warning@example.com',
        familyId: 'family-warning',
        children: [{ studentId: 'student-warning', classId: 'Z' }],
      },
      {
        guardianId: 'guardian-failed',
        guardianEmail: 'failed@example.com',
        familyId: null,
        children: [{ studentId: 'student-2', classId: 'A' }],
      },
    ],
  }
}

describe('email content preparation flow', () => {
  it('keeps mixed-outcome batches with explicit recipient decisions', async () => {
    const job = await emailContentPreparationService.prepare(createFlowInput())
    expect(job.summary.readyRecipients).toBe(1)
    expect(job.summary.warningRecipients).toBe(1)
    expect(job.summary.failedRecipients).toBe(1)
    expect(job.recipients.map(({ guardianId, status }) => [guardianId, status])).toEqual(expect.arrayContaining([
      ['guardian-ready', 'ready'], ['guardian-warning', 'warning'], ['guardian-failed', 'failed'],
    ]))
  })

  it('prepares block-based templates via the same composition path as apply-for-merge', async () => {
    const job = await emailContentPreparationService.prepare({
      ...createFlowInput(),
      template: {
        templateId: 'template-1',
        templateRevisionId: 'tmpl-rev-blocks',
        subjectTemplate: 'Hello {{guardian.email}}',
        bodyTemplate: '',
        blocks: [
          {
            type: 'custom-html',
            order: 0,
            visible: true,
            bodyHtml: '<p>Family {{family.id}} · {{newsletter.id}}</p>',
            config: {},
          },
        ],
      },
    })

    const ready = job.recipients.filter((r) => r.status === 'ready')
    expect(ready).toHaveLength(1)
    const body = ready[0].payload.renderedBody ?? ''
    expect(body).toContain('family-ready')
    expect(body).toContain('newsletter-1')
    expect(body).not.toContain('Articles in this newsletter')
  })
})
