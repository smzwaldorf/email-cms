import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AdminArticleListPage } from '@/pages/AdminArticleListPage'
import type { AdminNewsletter } from '@/types/admin'

vi.mock('@/services/adminService', () => ({
  adminService: {
    fetchNewsletterByWeek: vi.fn(),
    fetchNewsletter: vi.fn(),
    fetchArticlesByNewsletterId: vi.fn(),
    getAvailableArticlesByNewsletterId: vi.fn(),
    getNewsletterPublishReadiness: vi.fn(),
    fetchClasses: vi.fn(),
    fetchFamilies: vi.fn(),
    fetchNewsletterDeliveryBatches: vi.fn(),
    fetchNewsletterDeliveryRecipients: vi.fn(),
    reorderArticlesInNewsletterById: vi.fn(),
    updateArticleTargetingInNewsletterById: vi.fn(),
    addArticleToNewsletterById: vi.fn(),
    removeArticleFromNewsletterById: vi.fn(),
    createArticleForNewsletter: vi.fn(),
    publishNewsletterWithDelivery: vi.fn(),
    createNewsletterResendBatch: vi.fn(),
    archiveNewsletter: vi.fn(),
  },
  AdminServiceError: class extends Error {},
}))

vi.mock('@/components/admin/AdminLayout', () => ({
  AdminLayout: ({ children, headerAction }: { children: React.ReactNode; headerAction?: React.ReactNode }) => (
    <div>
      <div>{headerAction}</div>
      {children}
    </div>
  ),
}))

vi.mock('@/components/ErrorBoundary', () => ({
  ErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

vi.mock('@/components/LoadingSpinner', () => ({
  LoadingSpinner: () => <div>Loading...</div>,
}))

vi.mock('@/components/admin/NewsletterForm', () => ({
  NewsletterForm: () => <div data-testid="newsletter-form">Newsletter Form</div>,
}))

import { adminService } from '@/services/adminService'

type FetchNewsletterResult = Awaited<ReturnType<typeof adminService.fetchNewsletter>>
type FetchArticlesByNewsletterIdResult = Awaited<ReturnType<typeof adminService.fetchArticlesByNewsletterId>>
type AvailableArticlesResult = Awaited<ReturnType<typeof adminService.getAvailableArticlesByNewsletterId>>
type FetchClassesResult = Awaited<ReturnType<typeof adminService.fetchClasses>>
type FetchFamiliesResult = Awaited<ReturnType<typeof adminService.fetchFamilies>>
type FetchNewsletterDeliveryBatchesResult = Awaited<ReturnType<typeof adminService.fetchNewsletterDeliveryBatches>>
type CreateNewsletterResendBatchResult = Awaited<ReturnType<typeof adminService.createNewsletterResendBatch>>
type ArchiveNewsletterResult = Awaited<ReturnType<typeof adminService.archiveNewsletter>>

const MockInlineEditorRoute = () => {
  const location = useLocation()

  return (
    <div>
      <p>Inline Editor Route</p>
      <p data-testid="editor-path">{location.pathname}</p>
      <p data-testid="editor-search">{location.search}</p>
      <p data-testid="editor-state">
        {JSON.stringify(location.state)}
      </p>
    </div>
  )
}

const draftNewsletter = {
  id: 'newsletter-1',
  weekNumber: '2025-W48',
  title: 'Week 48',
  description: 'Description',
  releaseDate: '2025-11-30',
  status: 'draft' as const,
  articleCount: 2,
  createdAt: '2025-11-01',
  updatedAt: '2025-11-01',
  publishedAt: null,
  isPublished: false,
  isTemplate: false,
}

const publishedNewsletter = {
  ...draftNewsletter,
  status: 'published' as const,
  isPublished: true,
  publishedAt: '2025-11-30T10:00:00Z',
}

const archivedNewsletter = {
  ...publishedNewsletter,
  status: 'archived' as const,
}

const specialEditionPublishedNewsletter = {
  id: 'special-newsletter-1',
  weekNumber: null,
  title: 'Special Edition',
  description: 'Special issue',
  releaseDate: '2025-12-10',
  status: 'published' as const,
  articleCount: 1,
  createdAt: '2025-12-01',
  updatedAt: '2025-12-01',
  publishedAt: '2025-12-10T08:00:00Z',
  isPublished: true,
  isTemplate: false,
}

const mockArticles = [
  {
    id: 'article-1',
    title: 'Article One',
    content: '<p>One</p>',
    summary: null,
    weekNumber: '2025-W48',
    order: 1,
    status: 'draft' as const,
    createdAt: '2025-11-01',
    updatedAt: '2025-11-01',
    editedAt: '2025-11-01T10:00:00Z',
    newsletterTargetingMode: 'shared',
    newsletterTargetClassIds: [],
  },
  {
    id: 'article-2',
    title: 'Article Two',
    content: '<p>Two</p>',
    summary: null,
    weekNumber: '2025-W48',
    order: 2,
    status: 'draft' as const,
    createdAt: '2025-11-01',
    updatedAt: '2025-11-01',
    editedAt: '2025-11-01T11:00:00Z',
    newsletterTargetingMode: 'shared',
    newsletterTargetClassIds: [],
  },
]

describe('Admin newsletter workflow page', () => {
  let currentWeekNewsletter: AdminNewsletter = { ...draftNewsletter }

  beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    currentWeekNewsletter = { ...draftNewsletter }
    vi.mocked(adminService.fetchNewsletterByWeek).mockImplementation(async () => currentWeekNewsletter)
    vi.mocked(adminService.fetchNewsletter).mockImplementation(async () => specialEditionPublishedNewsletter as FetchNewsletterResult)
    vi.mocked(adminService.fetchArticlesByNewsletterId).mockResolvedValue(mockArticles as FetchArticlesByNewsletterIdResult)
    vi.mocked(adminService.getAvailableArticlesByNewsletterId).mockResolvedValue([
      {
        id: 'article-3',
        title: 'Article Three',
        content: '<p>Three</p>',
        summary: null,
        weekNumber: '',
        order: 0,
        status: 'draft',
        createdAt: '2025-11-01',
        updatedAt: '2025-11-01',
      },
    ] as AvailableArticlesResult)
    vi.mocked(adminService.getNewsletterPublishReadiness).mockResolvedValue({
      canPublish: true,
      issues: [],
    })
    vi.mocked(adminService.fetchClasses).mockResolvedValue([
      { id: 'A1', name: 'A1', description: '', studentIds: [], teacherIds: [], createdAt: '', updatedAt: '' },
    ] as FetchClassesResult)
    vi.mocked(adminService.fetchFamilies).mockResolvedValue([
      {
        id: 'family-1',
        familyName: 'Family One',
        parentIds: [],
        childIds: [],
        status: 'active',
        createdAt: '',
        updatedAt: '',
      },
    ] as FetchFamiliesResult)
    vi.mocked(adminService.fetchNewsletterDeliveryBatches).mockResolvedValue([] as FetchNewsletterDeliveryBatchesResult)
    vi.mocked(adminService.fetchNewsletterDeliveryRecipients).mockResolvedValue([])
    vi.mocked(adminService.reorderArticlesInNewsletterById).mockResolvedValue()
    vi.mocked(adminService.updateArticleTargetingInNewsletterById).mockResolvedValue()
    vi.mocked(adminService.addArticleToNewsletterById).mockResolvedValue({
      id: 'link-1',
      newsletter_id: 'newsletter-1',
      article_id: 'article-3',
      article_order: 3,
    })
    vi.mocked(adminService.publishNewsletterWithDelivery).mockImplementation(async () => {
      currentWeekNewsletter = { ...publishedNewsletter }
      return currentWeekNewsletter
    })
    vi.mocked(adminService.createNewsletterResendBatch).mockResolvedValue({
      id: 'batch-2',
      trigger: 'resend',
      audienceMode: 'all',
      state: 'completed',
      parentBatchId: 'batch-1',
      totalRecipients: 1,
      eligibleRecipients: 1,
      readyRecipients: 1,
      sentRecipients: 1,
      failedRecipients: 0,
      invalidRecipients: 0,
      createdAt: '2025-11-30T10:00:00Z',
    } as CreateNewsletterResendBatchResult)
    vi.mocked(adminService.archiveNewsletter).mockImplementation(async () => {
      currentWeekNewsletter = { ...archivedNewsletter }
      return currentWeekNewsletter
    })
  })

  const renderPage = (entry = '/admin/newsletters/2025-W48') =>
    render(
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/admin/newsletters/:weekNumber" element={<AdminArticleListPage />} />
          <Route path="/admin/newsletters/id/:id" element={<AdminArticleListPage />} />
          <Route path="/week/:weekNumber" element={<MockInlineEditorRoute />} />
          <Route path="/newsletter/:newsletterId" element={<MockInlineEditorRoute />} />
        </Routes>
      </MemoryRouter>
    )

  it('renders newsletter metadata and ordered articles', async () => {
    renderPage()

    expect(await screen.findByText('2025-W48')).toBeInTheDocument()
    expect(screen.getByTestId('newsletter-form')).toBeInTheDocument()
    expect(screen.getByText('Article One')).toBeInTheDocument()
    expect(screen.getByText('Article Two')).toBeInTheDocument()
  })

  it('labels readiness counts by family and parent email', async () => {
    vi.mocked(adminService.getNewsletterPublishReadiness).mockResolvedValue({
      canPublish: true,
      issues: [],
      audienceSummary: {
        mode: 'all',
        totalCandidates: 2,
        eligibleCount: 2,
        ineligibleCount: 0,
        eligibleRecipientCount: 3,
        selectedClassIds: [],
        selectedFamilyIds: [],
      },
    })
    renderPage()

    expect(await screen.findByText('候選家庭：2')).toBeInTheDocument()
    expect(screen.getByText('可投遞家庭：2')).toBeInTheDocument()
    expect(screen.getByText('排除家庭：0')).toBeInTheDocument()
    expect(screen.getByText('可寄送家長電子郵件：3')).toBeInTheDocument()
    expect(screen.getByText(/前三項以家庭計算；最後一項以 SMZ Auth/)).toBeInTheDocument()
  })

  it('reorders articles from the newsletter composition view', async () => {
    renderPage()

    await screen.findByText('Article One')
    fireEvent.click(screen.getAllByText('↓')[0])

    await waitFor(() => {
      expect(adminService.reorderArticlesInNewsletterById).toHaveBeenCalledWith('newsletter-1', ['article-2', 'article-1'])
    })
  })

  it('inserts a dragged article across multiple rows in one save and preserves class drafts', async () => {
    vi.mocked(adminService.fetchArticlesByNewsletterId).mockResolvedValueOnce([
      ...mockArticles,
      { ...mockArticles[0], id: 'article-4', title: 'Article Four', order: 3 },
    ] as FetchArticlesByNewsletterIdResult)
    renderPage()
    await screen.findByText('Article One')
    fireEvent.click(screen.getAllByLabelText('目標班級')[0])
    fireEvent.click(screen.getByLabelText('A1'))
    fireEvent.click(screen.getByRole('button', { name: '精簡排序' }))
    expect(screen.queryByLabelText('A1')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '完整檢視' }))

    // Supply the row geometry and primary pointer that jsdom lacks.
    const handles = screen.getAllByRole('button', { name: /拖曳排序/ })
    vi.spyOn(handles[0].closest('tbody')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 400, 300))
    handles.forEach((handle, index) => {
      const row = handle.closest('tr')!
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, [100, 300, 350][index], 400, index === 0 ? 200 : 50))
    })
    const pointer = (type: string, clientY: number) => Object.assign(
      new MouseEvent(type, { bubbles: true, clientX: 25, clientY, button: 0 }),
      { isPrimary: true }
    )
    fireEvent(handles[0], pointer('pointerdown', 125))
    fireEvent(document, pointer('pointermove', 135))
    fireEvent(document, pointer('pointermove', 225))
    expect(adminService.reorderArticlesInNewsletterById).not.toHaveBeenCalled()
    fireEvent(document, pointer('pointerup', 225))

    expect(await screen.findByText('文章順序已更新')).toBeInTheDocument()
    expect(adminService.reorderArticlesInNewsletterById).toHaveBeenCalledTimes(1)
    expect(adminService.reorderArticlesInNewsletterById).toHaveBeenCalledWith(
      'newsletter-1', ['article-2', 'article-4', 'article-1']
    )
    expect(screen.getByLabelText('A1')).toBeChecked()
    expect(screen.getByLabelText('A1').closest('tr')).toHaveTextContent('Article One')
  })

  it('cancels a keyboard drag without saving', async () => {
    renderPage()
    const handle = await screen.findByRole('button', { name: /拖曳排序：Article One/ })
    fireEvent.keyDown(handle, { code: 'Space' })
    expect(handle).toHaveAttribute('aria-pressed', 'true')
    // The keyboard sensor registers its document listener on the next tick.
    await new Promise(resolve => setTimeout(resolve, 0))
    fireEvent.keyDown(document, { code: 'Escape' })
    await waitFor(() => expect(handle).not.toHaveAttribute('aria-pressed', 'true'))
    expect(adminService.reorderArticlesInNewsletterById).not.toHaveBeenCalled()
  })

  it('blocks overlapping changes and restores the original order on failure', async () => {
    let rejectSave!: (reason: Error) => void
    vi.mocked(adminService.reorderArticlesInNewsletterById).mockReturnValueOnce(
      new Promise((_, reject) => { rejectSave = reject })
    )
    renderPage()
    await screen.findByText('Article One')
    fireEvent.click(screen.getAllByRole('button', { name: '下移' })[0])
    const firstHandle = () => screen.getAllByRole('button', { name: /拖曳排序/ })[0]
    expect(firstHandle()).toHaveAccessibleName(/Article Two/)
    expect(firstHandle()).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getAllByRole('button', { name: '移除' })[0]).toBeDisabled()
    rejectSave(new Error('offline'))
    expect(await screen.findByText(/儲存失敗，已還原文章順序/)).toBeInTheDocument()
    expect(firstHandle()).toHaveAccessibleName(/Article One/)
    expect(firstHandle()).toHaveAttribute('aria-disabled', 'false')
  })

  it('adds an existing article from newsletter context', async () => {
    renderPage()

    await screen.findByText('Article One')
    fireEvent.change(screen.getByLabelText('加入既有文章'), { target: { value: 'article-3' } })
    fireEvent.click(screen.getByText('加入文章'))

    await waitFor(() => {
      expect(adminService.addArticleToNewsletterById).toHaveBeenCalledWith('article-3', 'newsletter-1')
    })
  })

  it('updates article class targeting and keeps newsletter context', async () => {
    renderPage()

    await screen.findByText('Article One')
    const targetedRadios = screen.getAllByRole('radio', { name: '目標班級' })
    fireEvent.click(targetedRadios[0])
    fireEvent.click(screen.getByLabelText('A1'))
    fireEvent.click(screen.getAllByRole('button', { name: '儲存班級設定' })[0])

    await waitFor(() => {
      expect(adminService.updateArticleTargetingInNewsletterById).toHaveBeenCalledWith(
        'newsletter-1',
        'article-1',
        'targeted',
        ['A1']
      )
    })
  })

  it('distinguishes queued mail from provider acceptance and refreshes before resending', async () => {
    currentWeekNewsletter = { ...publishedNewsletter }
    const batch: FetchNewsletterDeliveryBatchesResult[number] = {
      id: 'batch-1', trigger: 'publish', audienceMode: 'all', state: 'queued', parentBatchId: null,
      totalRecipients: 1, eligibleRecipients: 1, readyRecipients: 0, sentRecipients: 0, failedRecipients: 0,
      invalidRecipients: 0, createdAt: '2025-11-30T10:00:00Z',
    }
    vi.mocked(adminService.fetchNewsletterDeliveryBatches).mockResolvedValueOnce([batch])
      .mockResolvedValue([{ ...batch, state: 'completed', sentRecipients: 1 }])
    vi.mocked(adminService.createNewsletterResendBatch).mockResolvedValue({ ...batch, trigger: 'resend' })
    renderPage()
    expect(await screen.findByText('等待寄送')).toBeInTheDocument()
    const resend = () => screen.getByRole('button', { name: /補發此批次/ })
    expect(resend()).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: '更新投遞狀態' }))
    expect(await screen.findByText('處理完成')).toBeInTheDocument()
    expect(screen.getByText('郵件服務已接受')).toBeInTheDocument()
    fireEvent.click(resend())
    expect(await screen.findByText('補發已排入佇列，共 1 位收件者。')).toBeInTheDocument()
  })

  // multi-step workflow is load-sensitive when the full suite runs in parallel
  it('updates lifecycle actions from publish to archive in the same workflow', { timeout: 15000, retry: 2 }, async () => {
    vi.mocked(adminService.getNewsletterPublishReadiness).mockResolvedValue({
      canPublish: true,
      issues: [],
      audienceSummary: {
        mode: 'all', totalCandidates: 2, eligibleCount: 2, ineligibleCount: 0,
        eligibleRecipientCount: 3, selectedClassIds: [], selectedFamilyIds: [],
      },
    })
    renderPage()

    fireEvent.click(await screen.findByRole('button', { name: '發布並寄送電子報' }))

    await waitFor(() => {
      expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('可寄送家長電子郵件：3'))
      expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('前三項以家庭計算'))
      expect(adminService.publishNewsletterWithDelivery).toHaveBeenCalledWith('newsletter-1', { mode: 'all' })
      expect(screen.getByRole('button', { name: '封存電子報' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: '發布並寄送電子報' })).not.toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: '封存電子報' }))

    await waitFor(() => {
      expect(adminService.archiveNewsletter).toHaveBeenCalledWith('newsletter-1')
      expect(screen.getByText('已封存')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: '封存電子報' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: '發布電子報' })).not.toBeInTheDocument()
    })
  })

  it('loads and manages special-edition newsletters via id routes', async () => {
    let currentSpecialNewsletter: AdminNewsletter = { ...specialEditionPublishedNewsletter }
    vi.mocked(adminService.fetchNewsletter).mockImplementation(async () => currentSpecialNewsletter as FetchNewsletterResult)
    vi.mocked(adminService.archiveNewsletter).mockImplementation(async () => {
      currentSpecialNewsletter = { ...currentSpecialNewsletter, status: 'archived' as const }
      return currentSpecialNewsletter as ArchiveNewsletterResult
    })

    renderPage('/admin/newsletters/id/special-newsletter-1')

    expect(await screen.findByText('Special Edition')).toBeInTheDocument()
    expect(adminService.fetchNewsletter).toHaveBeenCalledWith('special-newsletter-1')
    expect(adminService.fetchNewsletterByWeek).not.toHaveBeenCalled()

    const publicLink = screen.getByRole('link', { name: '查看公開頁面' })
    expect(publicLink).toHaveAttribute('href', '/newsletter/special-newsletter-1')

    fireEvent.click(screen.getByRole('button', { name: '封存電子報' }))

    await waitFor(() => {
      expect(adminService.archiveNewsletter).toHaveBeenCalledWith('special-newsletter-1')
      expect(screen.getByText('已封存')).toBeInTheDocument()
    })
  })

  it('keeps newsletter context across composition and editor transitions', async () => {
    renderPage()

    fireEvent.click((await screen.findAllByRole('button', { name: '編輯' }))[0])

    expect(await screen.findByText('Inline Editor Route')).toBeInTheDocument()
    expect(screen.getByTestId('editor-path')).toHaveTextContent('/week/2025-W48')
    expect(screen.getByTestId('editor-search')).toHaveTextContent('?admin=1')
    expect(screen.getByTestId('editor-state')).toHaveTextContent('"focusArticleId":"article-1"')
    expect(screen.getByTestId('editor-state')).toHaveTextContent('"startInEditMode":true')
  })
})
