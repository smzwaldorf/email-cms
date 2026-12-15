import { describe, expect, it } from 'vitest'
import { articleAudience } from '#/services/articleAudience'

describe('newsletter article targeting', () => {
  const shared = { targeting_mode: 'shared' } as const
  const targeted = { targeting_mode: 'targeted' as const, target_class_ids: ['A', 'B'] }
  const general = { visibility_type: 'public' } as const
  const restricted = { visibility_type: 'class_restricted' as const, restricted_to_classes: ['A', 'C'] }

  it('only shares public articles and intersects explicit limits', () => {
    expect(articleAudience(general, shared)).toBeNull()
    expect(articleAudience(restricted, shared)).toEqual(['A', 'C'])
    expect(articleAudience(general, targeted)).toEqual(['A', 'B'])
    expect(articleAudience(restricted, targeted)).toEqual(['A'])
  })

  it('fails closed for malformed or disjoint targets', () => {
    for (const ids of [null, [], [' '], ['B']]) {
      expect(articleAudience(restricted, { targeting_mode: 'targeted', target_class_ids: ids })).toEqual([])
    }
    expect(articleAudience(general, {})).toEqual([])
  })
})
