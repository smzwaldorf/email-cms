/**
 * Pure helpers that turn CMS article/newsletter data into presentation values
 * consumed by email templates (`article.image_url`, `article.date`, …).
 */
import { parseHTML } from 'linkedom'

const MARKDOWN_IMAGE_PATTERN = /!\[[^\]]*\]\(([^()\s]+)(?:\s+"[^"]*")?\)/

// TipTap stores the canonical key in data-storage-src and leaves src empty.
// linkedom preserves attribute casing in older imported HTML.
function imageSource(image: Element): string | undefined {
  const attributes = image.getAttributeNames()
  const value = (name: string) => image.getAttribute(attributes.find(key => key.toLowerCase() === name) ?? name)?.trim()
  const stored = value('data-storage-src')
  return stored?.startsWith('storage://media/') ? stored : value('src')
}

/** Full-article layouts also need real img sources before email media resolution. */
export function restoreArticleImageSources(html: string): string {
  if (!/data-storage-src/i.test(html)) return html
  const { document } = parseHTML(html)
  for (const image of Array.from(document.querySelectorAll('img'))) {
    const src = imageSource(image)
    if (!src?.startsWith('storage://media/')) continue
    for (const key of image.getAttributeNames()) {
      if (['data-storage-src', 'src'].includes(key.toLowerCase())) image.removeAttribute(key)
    }
    image.setAttribute('src', src)
  }
  return document.toString()
}

/**
 * Extract the first inline image URL from article content (TipTap HTML or
 * legacy markdown). Returns `null` when the article has no usable image.
 * `storage://` URLs are kept as-is; email preparation resolves explicitly approved permanent URLs later.
 */
export function extractFirstArticleImageUrl(content: string | null | undefined): string | null {
  if (!content) {
    return null
  }
  if (/<img\b/i.test(content)) {
    const { document } = parseHTML(content)
    for (const image of Array.from(document.querySelectorAll('img'))) {
      const src = imageSource(image)
      if (src && !/["'<>]/.test(src)) return src
    }
  }
  const markdownMatch = content.match(MARKDOWN_IMAGE_PATTERN)
  if (markdownMatch?.[1]) {
    return markdownMatch[1]
  }
  return null
}

/** Default hero image served by the reader app for articles without inline images. */
export function buildFallbackArticleImageUrl(publicAppBaseUrl: string): string {
  return `${publicAppBaseUrl.replace(/\/+$/, '')}/email/article-placeholder.jpg`
}

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

function formatDisplayDate(date: Date): string {
  return `${WEEKDAY_NAMES[date.getUTCDay()]} ${MONTH_NAMES[date.getUTCMonth()]} ${date.getUTCFullYear()}`
}

/** Monday of an ISO 8601 week, e.g. `2025-W43` → the Monday of week 43 (UTC). */
export function mondayOfIsoWeek(weekNumber: string): Date | null {
  const match = weekNumber.match(/^(\d{4})-W(\d{1,2})$/)
  if (!match) {
    return null
  }
  const year = Number.parseInt(match[1], 10)
  const week = Number.parseInt(match[2], 10)
  if (week < 1 || week > 53) {
    return null
  }
  // ISO week 1 always contains January 4th.
  const jan4 = new Date(Date.UTC(year, 0, 4))
  const jan4IsoDay = jan4.getUTCDay() === 0 ? 7 : jan4.getUTCDay()
  const week1Monday = new Date(jan4)
  week1Monday.setUTCDate(jan4.getUTCDate() - (jan4IsoDay - 1))
  const monday = new Date(week1Monday)
  monday.setUTCDate(week1Monday.getUTCDate() + (week - 1) * 7)
  return monday
}

/**
 * Display date shown under weekly announcement items, matching the
 * "Monday September 2025" style of the newsletter design.
 *
 * Prefers the Monday of the newsletter's ISO week; falls back to the
 * article timestamp for special editions without a week number.
 */
export function formatArticleDisplayDate(options: {
  weekNumber?: string | null
  articleTimestamp?: string | null
}): string {
  if (options.weekNumber) {
    const monday = mondayOfIsoWeek(options.weekNumber)
    if (monday) {
      return formatDisplayDate(monday)
    }
  }
  if (options.articleTimestamp) {
    const parsed = new Date(options.articleTimestamp)
    if (!Number.isNaN(parsed.getTime())) {
      return formatDisplayDate(parsed)
    }
  }
  return formatDisplayDate(new Date())
}
