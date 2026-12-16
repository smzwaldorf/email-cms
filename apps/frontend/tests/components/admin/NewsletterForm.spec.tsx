import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { NewsletterForm } from '@/components/admin/NewsletterForm'
import { adminService } from '@/services/adminService'
import { BrowserRouter } from 'react-router-dom'

// Mock adminService
vi.mock('@/services/adminService', () => ({
  adminService: {
    createNewsletter: vi.fn(),
    createNewsletterFromTemplate: vi.fn(),
    createTemplateFromNewsletter: vi.fn(),
    updateNewsletter: vi.fn(),
    fetchNewsletterTemplates: vi.fn(),
    fetchNewsletters: vi.fn(),
  },
  AdminServiceError: class extends Error {},
}))

// Mock useNavigate
const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

describe('NewsletterForm', () => {
  afterEach(() => vi.useRealTimers())

  it.each([
    [2026, 8, 16, '2026-W39', '2026-09-20'],
    [2025, 11, 28, '2026-W01', '2026-01-04'],
    [2020, 11, 27, '2020-W53', '2021-01-03'],
    [2021, 0, 1, '2021-W01', '2021-01-03'],
  ])('uses ISO week-year and local release date for %s-%s-%s', (year, month, day, week, date) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(year, month, day, 0, 30))
    render(<BrowserRouter><NewsletterForm /></BrowserRouter>)
    fireEvent.click(screen.getByText('自動填寫下週'))
    expect(screen.getByLabelText(/週次/)).toHaveValue(week)
    expect(screen.getByLabelText(/預計發布日期/)).toHaveValue(date)
  })

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(adminService.fetchNewsletterTemplates).mockResolvedValue([])
    vi.mocked(adminService.fetchNewsletters).mockResolvedValue([])
  })

  it('renders form fields correctly', () => {
    render(
      <BrowserRouter>
        <NewsletterForm />
      </BrowserRouter>
    )

    expect(screen.getByLabelText(/週次/)).toBeInTheDocument()
    expect(screen.getByLabelText(/預計發布日期/)).toBeInTheDocument()
    expect(screen.getByText('建立電子報')).toBeInTheDocument()
  })

  it('loads announcements for the current draft and saves H1 changes with its metadata', async () => {
    const newsletter = {
      id: 'draft-1', status: 'draft' as const, isTemplate: false, articleCount: 0, isPublished: false,
      releaseDate: '2026-12-16', createdAt: '', updatedAt: '', publishedAt: null,
      announcementsHtml: '<p>行政處公告</p><p>活動詳情</p>',
    }
    vi.mocked(adminService.updateNewsletter).mockResolvedValueOnce(newsletter)
    render(<BrowserRouter><NewsletterForm mode="edit" newsletter={newsletter} onSuccess={vi.fn()} /></BrowserRouter>)
    const editor = screen.getByRole('textbox', { name: '本週重要事情佈達' })
    expect(editor).toHaveTextContent('活動詳情')
    fireEvent.click(screen.getByRole('button', { name: 'H1 公告' }))
    expect(editor.querySelector('h1')).toHaveTextContent('行政處公告')
    fireEvent.click(screen.getByText('儲存電子報'))
    await waitFor(() => expect(adminService.updateNewsletter).toHaveBeenCalledWith('draft-1', expect.objectContaining({
      announcementsHtml: '<h1>行政處公告</h1><p>活動詳情</p>',
    })))
  })

  it('validates week number format', async () => {
    render(
      <BrowserRouter>
        <NewsletterForm />
      </BrowserRouter>
    )

    const weekInput = screen.getByLabelText(/週次/)
    const dateInput = screen.getByLabelText(/預計發布日期/)
    const submitBtn = screen.getByText('建立電子報')

    fireEvent.change(weekInput, { target: { value: 'invalid-format' } })
    fireEvent.change(dateInput, { target: { value: '2025-01-01' } })
    fireEvent.click(submitBtn)

    await waitFor(() => {
      expect(screen.getByText(/週次格式錯誤/)).toBeInTheDocument()
    })
    expect(adminService.createNewsletter).not.toHaveBeenCalled()
  })

  it('submits form with valid data', async () => {
    vi.mocked(adminService.createNewsletter).mockResolvedValueOnce({
      id: 'newsletter-1',
      weekNumber: '2025-W48',
      title: null,
      description: null,
      releaseDate: '2025-11-30',
      status: 'draft',
      articleCount: 0,
      createdAt: '2025-11-01',
      updatedAt: '2025-11-01',
      publishedAt: null,
      isPublished: false,
      isTemplate: false,
    })

    render(
      <BrowserRouter>
        <NewsletterForm />
      </BrowserRouter>
    )

    const weekInput = screen.getByLabelText(/週次/)
    const dateInput = screen.getByLabelText(/預計發布日期/)
    const submitBtn = screen.getByText('建立電子報')

    fireEvent.change(weekInput, { target: { value: '2025-W48' } })
    fireEvent.change(dateInput, { target: { value: '2025-11-30' } })
    fireEvent.click(submitBtn)

    await waitFor(() => {
      expect(adminService.createNewsletter).toHaveBeenCalledWith(
        '2025-W48',
        '2025-11-30',
        {
          title: '',
          description: '',
        }
      )
      expect(mockNavigate).toHaveBeenCalledWith('/admin/newsletters/2025-W48')
    })
  })

  it('submits form with template selection', async () => {
    vi.mocked(adminService.fetchNewsletterTemplates).mockResolvedValueOnce([
      {
        id: 'template-1',
        weekNumber: '2025-W47',
        title: 'Week 47',
        description: null,
        releaseDate: '2025-11-23',
        status: 'published',
        articleCount: 3,
        createdAt: '2025-11-20',
        updatedAt: '2025-11-20',
        publishedAt: '2025-11-23',
        isPublished: true,
        isTemplate: true,
      },
    ])
    vi.mocked(adminService.createNewsletterFromTemplate).mockResolvedValueOnce({
      id: 'newsletter-2',
      weekNumber: '2025-W48',
      title: 'Week 48',
      description: 'Copied',
      releaseDate: '2025-11-30',
      status: 'draft',
      articleCount: 3,
      createdAt: '2025-11-25',
      updatedAt: '2025-11-25',
      publishedAt: null,
      isPublished: false,
      isTemplate: false,
    })

    render(
      <BrowserRouter>
        <NewsletterForm />
      </BrowserRouter>
    )

    await waitFor(() => {
      expect(adminService.fetchNewsletterTemplates).toHaveBeenCalled()
    })

    fireEvent.change(screen.getByTestId('template-select'), { target: { value: 'template-1' } })
    fireEvent.change(screen.getByLabelText(/週次/), { target: { value: '2025-W48' } })
    fireEvent.change(screen.getByLabelText(/預計發布日期/), { target: { value: '2025-11-30' } })
    fireEvent.click(screen.getByText('建立電子報'))

    await waitFor(() => {
      expect(adminService.createNewsletterFromTemplate).toHaveBeenCalledWith('template-1', {
        weekNumber: '2025-W48',
        title: '',
        description: '',
        releaseDate: '2025-11-30',
      })
    })
  })

  it('submits draft metadata updates in edit mode', async () => {
    const onSuccess = vi.fn()
    vi.mocked(adminService.updateNewsletter).mockResolvedValueOnce({
      id: 'newsletter-1',
      weekNumber: '2025-W48',
      title: 'Updated title',
      description: 'Updated description',
      releaseDate: '2025-11-30',
      status: 'draft',
      articleCount: 1,
      createdAt: '2025-11-01',
      updatedAt: '2025-11-02',
      publishedAt: null,
      isPublished: false,
      isTemplate: false,
    })

    render(
      <BrowserRouter>
        <NewsletterForm
          mode="edit"
          newsletter={{
            id: 'newsletter-1',
            weekNumber: '2025-W48',
            title: 'Original title',
            description: 'Original description',
            releaseDate: new Date(2025, 10, 29).toISOString(),
            status: 'draft',
            articleCount: 1,
            createdAt: '2025-11-01',
            updatedAt: '2025-11-01',
            publishedAt: null,
            isPublished: false,
            isTemplate: false,
          }}
          onSuccess={onSuccess}
        />
      </BrowserRouter>
    )

    expect(screen.getByLabelText(/預計發布日期/)).toHaveValue('2025-11-29')
    fireEvent.change(screen.getByLabelText(/標題/), { target: { value: 'Updated title' } })
    fireEvent.change(screen.getByLabelText(/摘要/), { target: { value: 'Updated description' } })
    fireEvent.change(screen.getByLabelText(/預計發布日期/), { target: { value: '2025-11-30' } })
    fireEvent.click(screen.getByText('儲存電子報'))

    await waitFor(() => {
      expect(adminService.updateNewsletter).toHaveBeenCalledWith('newsletter-1', {
        weekNumber: '2025-W48',
        title: 'Updated title',
        description: 'Updated description',
        releaseDate: '2025-11-30',
      })
      expect(onSuccess).toHaveBeenCalled()
    })
  })

  it('hides release date and does not send it when editing a template', async () => {
    const onSuccess = vi.fn()
    vi.mocked(adminService.updateNewsletter).mockResolvedValueOnce({
      id: 'template-1',
      weekNumber: null,
      title: 'Updated template title',
      description: 'Updated template description',
      releaseDate: '2025-11-30',
      status: 'draft',
      articleCount: 2,
      createdAt: '2025-11-01',
      updatedAt: '2025-11-02',
      publishedAt: null,
      isPublished: false,
      isTemplate: true,
    })

    render(
      <BrowserRouter>
        <NewsletterForm
          mode="edit"
          newsletter={{
            id: 'template-1',
            weekNumber: null,
            title: 'Original template title',
            description: 'Original template description',
            releaseDate: '2025-11-29',
            status: 'draft',
            articleCount: 2,
            createdAt: '2025-11-01',
            updatedAt: '2025-11-01',
            publishedAt: null,
            isPublished: false,
            isTemplate: true,
          }}
          onSuccess={onSuccess}
        />
      </BrowserRouter>
    )

    expect(screen.queryByLabelText(/預計發布日期/)).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/標題/), { target: { value: 'Updated template title' } })
    fireEvent.change(screen.getByLabelText(/摘要/), { target: { value: 'Updated template description' } })
    fireEvent.click(screen.getByText('儲存電子報'))

    await waitFor(() => {
      expect(adminService.updateNewsletter).toHaveBeenCalledWith('template-1', {
        weekNumber: null,
        title: 'Updated template title',
        description: 'Updated template description',
      })
      expect(onSuccess).toHaveBeenCalled()
    })
  })

  it('creates a template from an existing newsletter source', async () => {
    vi.mocked(adminService.fetchNewsletters).mockResolvedValueOnce([
      {
        id: 'newsletter-source-1',
        weekNumber: '2025-W47',
        title: 'Week 47',
        description: 'Source',
        releaseDate: '2025-11-23',
        status: 'published',
        articleCount: 3,
        createdAt: '2025-11-20',
        updatedAt: '2025-11-20',
        publishedAt: '2025-11-23',
        isPublished: true,
        isTemplate: false,
      },
    ])
    vi.mocked(adminService.createTemplateFromNewsletter).mockResolvedValueOnce({
      id: 'template-1',
      weekNumber: null,
      title: 'Week 47 Template',
      description: 'Template',
      releaseDate: '2025-11-23',
      status: 'draft',
      articleCount: 3,
      createdAt: '2025-11-25',
      updatedAt: '2025-11-25',
      publishedAt: null,
      isPublished: false,
      isTemplate: true,
    })

    render(
      <BrowserRouter>
        <NewsletterForm mode="create-template" />
      </BrowserRouter>
    )

    await waitFor(() => {
      expect(adminService.fetchNewsletters).toHaveBeenCalled()
    })

    fireEvent.change(screen.getByTestId('source-newsletter-select'), { target: { value: 'newsletter-source-1' } })
    fireEvent.change(screen.getByLabelText(/標題/), { target: { value: 'Week 47 Template' } })
    expect(screen.queryByLabelText(/預計發布日期/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('建立模板'))

    await waitFor(() => {
      expect(adminService.createTemplateFromNewsletter).toHaveBeenCalledWith('newsletter-source-1', {
        title: 'Week 47 Template',
        description: '',
        releaseDate: undefined,
      })
    })
  })

  it('handles API errors', async () => {
    const errorMsg = 'Failed to create'
    vi.mocked(adminService.createNewsletter).mockRejectedValueOnce(new Error(errorMsg))

    render(
      <BrowserRouter>
        <NewsletterForm />
      </BrowserRouter>
    )

    const weekInput = screen.getByLabelText(/週次/)
    const dateInput = screen.getByLabelText(/預計發布日期/)
    const submitBtn = screen.getByText('建立電子報')

    fireEvent.change(weekInput, { target: { value: '2025-W48' } })
    fireEvent.change(dateInput, { target: { value: '2025-11-30' } })
    fireEvent.click(submitBtn)

    await waitFor(() => {
      expect(screen.getByText(errorMsg)).toBeInTheDocument()
    })
  })
})
