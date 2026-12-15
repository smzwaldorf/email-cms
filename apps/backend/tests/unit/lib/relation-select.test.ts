import { beforeEach, describe, expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => ({ query: vi.fn() }))
vi.mock('#/lib/db', () => ({ query: mocks.query }))
import { from } from '#/lib/query'

describe('relation select projections', () => {
  beforeEach(() => mocks.query.mockReset().mockResolvedValue({ rows: [], rowCount: 0 }))
  it('returns only requested mutation columns, including delivery status transitions', async () => {
    await from('newsletter_delivery_batch_recipients').update({ send_status: 'sent' }).eq('id', 'r1').select('id').single()
    await from('newsletters').insert({ title: 'First' }).select('id, title')
    await from('newsletters').delete().eq('id', 'n1').select('id')
    await from('newsletters').update({ title: 'Second' }).eq('id', 'n1')
    const sql = mocks.query.mock.calls.map(call => call[0])
    expect(sql[0]).toMatch(/RETURNING "id"$/)
    expect(sql[1]).toMatch(/RETURNING "id", "title"$/)
    expect(sql[2]).toMatch(/RETURNING "id"$/)
    expect(sql[3]).not.toContain('RETURNING')
  })
  it('keeps multi-column student and class embeds separate from base columns', async () => {
    const result = await from('student_class_enrollment')
      .select('student_id, students(name, is_active), classes(class_name, class_code, is_active)')
    expect(result.error).toBeNull()
    const sql = mocks.query.mock.calls[0][0]
    expect(sql).toContain('LEFT JOIN "students"')
    expect(sql).toContain('LEFT JOIN "classes"')
    expect(sql).toContain("'is_active', \"students\".\"is_active\"")
    expect(sql).toContain("'class_code', \"classes\".\"class_code\"")
  })
  it('retains explicit inner joins with multi-column projections', async () => {
    await from('newsletter_articles').select('article_order, articles!inner(title, content)')
    expect(mocks.query.mock.calls[0][0]).toContain('INNER JOIN "articles"')
  })
  it('rejects unbalanced relation projections before executing SQL', () => {
    expect(() => from('student_class_enrollment').select('students(name, is_active')).toThrow('Unbalanced')
    expect(mocks.query).not.toHaveBeenCalled()
  })
  it('counts newsletter articles without joining or duplicating newsletter rows', async () => {
    const result = await from('newsletters').select('*, newsletter_articles(count)')
    expect(result.error).toBeNull()
    const sql = mocks.query.mock.calls[0][0]
    expect(sql).toContain("jsonb_build_array(jsonb_build_object('count', count(*)))")
    expect(sql).toContain('"newsletter_articles"."newsletter_id" = "newsletters"."id"')
    expect(sql).not.toContain('JOIN')
  })
})
