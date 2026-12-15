import type { ArticleRow, NewsletterArticleRow } from '#/types/database'

export type Placement = Pick<NewsletterArticleRow, 'targeting_mode' | 'target_class_ids'>

// A placement can narrow an article's audience, never widen it.
// null means everyone. An empty list means no parent may receive it.
export function articleAudience(
  article: Pick<ArticleRow, 'visibility_type' | 'restricted_to_classes'>,
  placement: Placement,
): string[] | null {
  const classes = (ids?: string[] | null) =>
    Array.isArray(ids) ? [...new Set(ids.filter(id => typeof id === 'string' && id.trim()))] : []
  const allowed = article.visibility_type === 'public' ? null :
    article.visibility_type === 'class_restricted' ? classes(article.restricted_to_classes) : []
  if (placement.targeting_mode === 'shared') return allowed
  if (placement.targeting_mode !== 'targeted') return []
  const targets = classes(placement.target_class_ids)
  return allowed === null ? targets : targets.filter(id => allowed.includes(id))
}

export function placedArticle(article: ArticleRow, placement: Placement): ArticleRow {
  const ids = articleAudience(article, placement)
  return ids === null ? article : { ...article, visibility_type: 'class_restricted', restricted_to_classes: ids }
}
