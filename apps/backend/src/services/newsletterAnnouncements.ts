import type { EmailTemplateBlock } from '#/types/emailTemplate'
import { parseHTML } from 'linkedom'
import { renderPrecompiledEmailTemplate } from '../generated/emailTemplateSpecs'

const templateRoot = '/templates/email/smz-school-news'
const allowed = new Set(['strong', 'b', 'em', 'i', 'u', 's', 'code', 'blockquote', 'li'])
const discard = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'svg',
  'math',
  'template',
  'noscript',
  'head',
])
const visible = (text: string) => /[^\s\u200b-\u200d\ufeff]/.test(text)

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

// Rebuild only editor-supported markup. Never copy input attributes or styles into the email.
function renderNode(node: Node): string {
  if (node.nodeType === 3) return escapeHtml(node.textContent ?? '')
  if (node.nodeType !== 1) return ''
  const element = node as Element
  const tag = element.localName.toLowerCase()
  if (discard.has(tag)) return ''
  if (tag === 'br') return '<br>'
  const inner = Array.from(node.childNodes, renderNode).join('')
  if (tag === 'a') {
    const href = element.getAttribute('href')?.trim() ?? ''
    if (!/^(https?:\/\/|mailto:|tel:)/i.test(href)) return inner
    return `<a href="${escapeHtml(href)}" style="color:#786751;text-decoration:underline;">${inner}</a>`
  }
  if (tag === 'p' || tag === 'div') return `<p style="margin:0 0 4px;">${inner}</p>`
  if (tag === 'ul' || tag === 'ol')
    return `<${tag} style="margin:0 0 4px;padding-left:20px;">${inner}</${tag}>`
  return allowed.has(tag) ? `<${tag}>${inner}</${tag}>` : inner
}

export function renderNewsletterAnnouncements(html?: string | null): string {
  if (!html?.trim()) return ''
  const { document } = parseHTML('<html><body></body></html>')
  document.body.innerHTML = html
  const items: { title: string; body: string }[] = []
  let current = { title: '', body: '' }
  for (const node of Array.from(document.body.childNodes)) {
    if (node.nodeName === 'H1') {
      const title = node.textContent?.trim() ?? ''
      if (!visible(title)) continue
      current = { title, body: '' }
      items.push(current)
    } else {
      const body = renderNode(node)
      if (!visible(body.replace(/<[^>]*>/g, ''))) continue
      // Keep an introduction or a body-only announcement without inventing a title.
      if (!items.length) items.push(current)
      current.body += body
    }
  }
  if (!items.length) return ''
  return renderPrecompiledEmailTemplate(
    `${templateRoot}/partials/announcements.hbs`,
    {
      items,
      scriptTitle: 'The weekly news',
      sectionTitle: '本週重要事情佈達',
    },
    {
      weeklyDivider: `${templateRoot}/blocks/weekly-divider.hbs`,
      assetWeeklyBanner: `${templateRoot}/partials/assets/weekly-banner.hbs`,
    }
  )
}

// Older synced templates have no per-issue slot. Keep their custom content intact,
// and drop only the exact placeholder shipped by the file-template preview.
function isPreviewPlaceholder(block: EmailTemplateBlock): boolean {
  return (
    block.config.htmlSlot === 'communityAnnouncement' &&
    block.bodyHtml.replace(/<[^>]+>/g, '').trim() ===
      'This is sample injected HTML for file-template preview and sync.'
  )
}

export function withNewsletterAnnouncements(
  blocks: EmailTemplateBlock[],
  html: string
): EmailTemplateBlock[] {
  const result = blocks.filter((block) => !isPreviewPlaceholder(block))
  const slot = result.find((block) => block.config.htmlSlot === 'newsletterAnnouncements')
  if (slot) {
    return result.map((block) =>
      block !== slot
        ? block
        : {
            ...block,
            visible: block.visible && Boolean(html),
            config: { ...block.config, newsletterAnnouncements: html },
          }
    )
  }
  if (!html) return result

  const weekly = result.findIndex((block) => block.type === 'weekly-summary-list')
  const footer = result.findIndex((block) => block.type === 'footer')
  const index = weekly >= 0 ? weekly + 1 : footer >= 0 ? footer : result.length
  result.splice(index, 0, {
    type: 'custom-html',
    order: result[index]?.order ?? result.at(-1)?.order ?? 0,
    visible: true,
    // Insert as a token value so braces in the editor's text are never evaluated.
    bodyHtml: '{{newsletterAnnouncements}}',
    config: { newsletterAnnouncements: html },
  })
  return result
}
