import { renderNewsletterAnnouncements } from './newsletterAnnouncements'
import { DEFAULT_EMAIL_TEMPLATE_PREVIEW_SAMPLES } from '#/services/emailTemplateService'
import type { FileEmailTemplateRenderContext } from '#/types/fileEmailTemplate'

export function createDefaultFileEmailTemplateRenderContext(): FileEmailTemplateRenderContext {
  return {
    templateContext: {
      guardian: { id: 'preview-guardian', email: 'guardian@example.com' },
      family: { id: 'preview-family' },
      newsletter: {
        id: 'preview-newsletter',
        title: 'Preview Weekly Newsletter',
        revisionId: 'preview-revision',
        url: 'https://example.com/week/2025-W38',
      },
      classes: { ids: ['A1'] },
    },
    sharedArticles: DEFAULT_EMAIL_TEMPLATE_PREVIEW_SAMPLES.sharedArticles,
    classes: DEFAULT_EMAIL_TEMPLATE_PREVIEW_SAMPLES.classes,
    weeklyItems: DEFAULT_EMAIL_TEMPLATE_PREVIEW_SAMPLES.weeklyItems,
    injectedHtml: {
      newsletterAnnouncements: renderNewsletterAnnouncements(
        '<h1>行政處公告</h1><p>本週五下午舉行親師座談會，歡迎家長參加。</p><h1>秋冬專題講座</h1><p>講座將於週六上午在學校禮堂舉行。</p>',
      ),
      communityAnnouncement:
        '<p style="margin:0;">This is sample injected HTML for file-template preview and sync.</p>',
      bodySlot: '<p style="margin:0;">This is sample injected HTML for file-template preview and sync.</p>',
    },
  }
}
