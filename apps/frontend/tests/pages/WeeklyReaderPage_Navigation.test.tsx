import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { WeeklyReaderPage } from '@/pages/WeeklyReaderPage'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import * as useFetchWeeklyHook from '@/hooks/useFetchWeekly'
import * as useFetchArticleHook from '@/hooks/useFetchArticle'
import PermissionService from '@/services/PermissionService'
import ArticleService from '@/services/ArticleService'

type ArticleListViewProps = {
  disabled?: boolean
  headerAction?: React.ReactNode
}

type ArticleEditorProps = {
  onSave?: (values: { title: string }) => void
}

type DisabledProps = {
  disabled?: boolean
}

type FetchWeeklyResult = ReturnType<typeof useFetchWeeklyHook.useFetchWeekly>
type FetchArticleResult = ReturnType<typeof useFetchArticleHook.useFetchArticle>
type AuthResult = ReturnType<typeof useAuth>
type NavigationResult = ReturnType<typeof useNavigation>
type ArticleByIdResult = Awaited<ReturnType<typeof ArticleService.getArticleById>>

// Mock child components to verify props
vi.mock('@/components/ArticleListView', () => ({ 
  ArticleListView: (props: ArticleListViewProps) => (
    <div data-testid="article-list" data-disabled={props.disabled ? 'true' : 'false'}>
      Article List
      {props.headerAction}
    </div>
  ) 
}))
vi.mock('@/components/ArticleContent', () => ({ ArticleContent: () => <div data-testid="article-content">Article Content</div> }))
vi.mock('@/components/ArticleEditor', () => ({
  ArticleEditor: (props: ArticleEditorProps) => (
    <div data-testid="article-editor">
      Article Editor
      <button onClick={() => props.onSave?.({ title: 'Saved Title' })}>Mock Save</button>
    </div>
  )
}))
vi.mock('@/components/NavigationBar', () => ({ 
  NavigationBar: (props: DisabledProps) => <div data-testid="nav-bar" data-disabled={props.disabled ? 'true' : 'false'}>Nav Bar</div> 
}))
vi.mock('@/components/SideButton', () => ({ 
  SideButton: (props: DisabledProps) => <div data-testid="side-btn" data-disabled={props.disabled ? 'true' : 'false'}>Side Button</div> 
}))
vi.mock('@/components/UserMenu', () => ({ UserMenu: () => <div data-testid="user-menu">User Menu</div> }))
vi.mock('@/components/LoadingTimeout', () => ({ useLoadingTimeout: () => ({ isTimedOut: false }) }))

// Mock dependencies
vi.mock('@/hooks/useFetchWeekly')
vi.mock('@/hooks/useFetchArticle')
vi.mock('@/hooks/useReadStatus', () => ({
  useReadStatus: () => ({ readArticleIds: new Set(), markAsRead: vi.fn() }),
}))
vi.mock('@/services/PermissionService', () => ({
  default: {
    canEditArticle: vi.fn(),
    canViewArticle: vi.fn(),
  }
}))
vi.mock('@/services/ArticleService', () => ({
  default: {
    getArticleById: vi.fn(),
    updateArticle: vi.fn(),
  }
}))

vi.mock('@/context/AuthContext', () => ({
  useAuth: vi.fn(),
  AuthProvider: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock('@/context/NavigationContext', () => ({
  useNavigation: vi.fn(),
  NavigationProvider: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))

const mockNavigate = vi.fn()
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  }
})

import { useAuth } from '@/context/AuthContext'
import { useNavigation } from '@/context/NavigationContext'

// Mock data
const mockArticles = [
  {
    id: 'article-1',
    title: 'Article 1',
    content: 'Content 1',
    order: 1,
    weekNumber: '11111111-1111-1111-1111-111111111111',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    isPublished: true,
  },
  {
    id: 'article-2',
    title: 'Article 2',
    content: 'Content 2',
    order: 2,
    weekNumber: '11111111-1111-1111-1111-111111111111',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    isPublished: true,
  },
]

describe('WeeklyReaderPage Navigation', () => {
  const mockSetCurrentNewsletter = vi.fn()
  const mockSetArticleList = vi.fn()
  const mockSetCurrentArticle = vi.fn()
  const mockSetNextArticleId = vi.fn()
  
  beforeEach(() => {
    vi.clearAllMocks()

    // Mock useFetchWeekly
    vi.spyOn(useFetchWeeklyHook, 'useFetchWeekly').mockReturnValue({
      articles: mockArticles as FetchWeeklyResult['articles'],
      newsletter: { totalArticles: 2 } as FetchWeeklyResult['newsletter'],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as FetchWeeklyResult)

    // Mock useFetchArticle
    vi.spyOn(useFetchArticleHook, 'useFetchArticle').mockReturnValue({
      article: mockArticles[0] as FetchArticleResult['article'],
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    } as FetchArticleResult)

    // Mock useAuth
    vi.mocked(useAuth).mockReturnValue({
      user: { id: '00000000-0000-0000-0000-000000000000', email: 'test@example.com' } as AuthResult['user'],
      isAuthenticated: true,
      isLoading: false,
      signIn: vi.fn(),
      signOut: vi.fn(),
    } as AuthResult)

    // Mock useNavigation
    vi.mocked(useNavigation).mockReturnValue({
      navigationState: {
        currentNewsletterId: '11111111-1111-1111-1111-111111111111',
        currentArticleId: 'article-1',
        currentArticleOrder: 1,
        totalArticlesInWeek: 2,
        articleList: mockArticles as NavigationResult['navigationState']['articleList'],
        isLoading: false,
        error: undefined,
        previousArticleId: undefined,
        nextArticleId: 'article-2',
      },
      setCurrentNewsletter: mockSetCurrentNewsletter,
      setCurrentArticle: mockSetCurrentArticle,
      setLoading: vi.fn(),
      setError: vi.fn(),
      setArticleList: mockSetArticleList,
      setPreviousArticleId: vi.fn(),
      setNextArticleId: mockSetNextArticleId,
      refreshArticleList: vi.fn(),
    } as NavigationResult)

    // Mock PermissionService
    vi.mocked(PermissionService.canEditArticle).mockResolvedValue(true)
    vi.mocked(ArticleService.getArticleById).mockResolvedValue(mockArticles[0] as ArticleByIdResult)
  })

  const renderPage = (initialEntry: string | { pathname: string; state?: unknown } = '/newsletter/11111111-1111-1111-1111-111111111111') => {
    return render(
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/newsletter/:newsletterId" element={<WeeklyReaderPage />} />
        </Routes>
      </MemoryRouter>
    )
  }

  const startMobileGesture = async () => {
    renderPage()
    await screen.findByText('編輯文章')
    const [, content] = screen.getAllByTestId('article-content') // Desktop, then mobile.
    const point = (clientX: number, clientY: number) => ({ clientX, clientY })
    const start = () => fireEvent.touchStart(content, { touches: [point(200, 400)] })
    start()
    return {
      page: content.parentElement!,
      start,
      move: (x: number, y: number) =>
        fireEvent.touchMove(content, { touches: [point(x, y)], cancelable: true }),
      end: (x: number, y: number) =>
        fireEvent.touchEnd(content, { changedTouches: [point(x, y)] }),
      cancel: () => fireEvent.touchCancel(content),
    }
  }

  it('keeps vertical scrolling native even when the finger later drifts sideways', async () => {
    const { page, move, end } = await startMobileGesture()
    expect(move(195, 401)).toBe(true) // Ignore small initial jitter.
    expect(page.style.transform).toBe('translateX(0px)')
    expect(move(196, 370)).toBe(true)
    expect(move(100, 350)).toBe(true)
    expect(page.style.transform).toBe('translateX(0px)')
    end(100, 350)
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('prevents vertical scrolling after a horizontal swipe starts and advances once', async () => {
    const { page, move, end } = await startMobileGesture()
    expect(move(180, 396)).toBe(false) // Native scrolling was prevented.
    expect(move(140, 250)).toBe(false)
    expect(page.style.transform).toBe('translateX(-60px)')
    end(140, 250)
    expect(page.style.transform).toBe('translateX(0px)')
    expect(mockNavigate).toHaveBeenCalledTimes(1)
    expect(mockSetCurrentArticle).toHaveBeenCalledWith('article-2', 2)
  })

  it('resets canceled and short swipes before the next scroll', async () => {
    const { page, start, move, end, cancel } = await startMobileGesture()
    move(100, 400)
    cancel()
    expect(page.style.transform).toBe('translateX(0px)')
    start()
    move(180, 401)
    end(180, 401)
    expect(page.style.transform).toBe('translateX(0px)')
    start()
    expect(move(201, 450)).toBe(true)
    end(120, 450)
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('should hide navigation when entering edit mode', async () => {
    renderPage()

    // Wait for permission check
    await waitFor(() => {
      expect(screen.getByText('編輯文章')).toBeInTheDocument()
    })

    // Click edit button
    fireEvent.click(screen.getByText('編輯文章'))

    // Verify ArticleListView is disabled
    const articleList = screen.getByTestId('article-list')
    expect(articleList).toHaveAttribute('data-disabled', 'true')

    // Verify NavigationBar is hidden
    expect(screen.queryByTestId('nav-bar')).not.toBeInTheDocument()

    // Verify SideButtons are hidden (desktop)
    expect(screen.queryByTestId('side-btn')).not.toBeInTheDocument()
  })

  it('should enable navigation when not in edit mode', async () => {
    renderPage()

    // Wait for permission check
    await waitFor(() => {
      expect(screen.getByText('編輯文章')).toBeInTheDocument()
    })

    // Verify ArticleListView is NOT disabled
    const articleList = screen.getByTestId('article-list')
    expect(articleList).toHaveAttribute('data-disabled', 'false')

    // Verify NavigationBar is NOT disabled
    const navBars = screen.getAllByTestId('nav-bar')
    navBars.forEach(navBar => {
      expect(navBar).toHaveAttribute('data-disabled', 'false')
    })
  })

  it('should show back-to-admin action after save when entered from admin edit flow', async () => {
    renderPage({
      pathname: '/newsletter/11111111-1111-1111-1111-111111111111',
      state: { focusArticleId: 'article-1', startInEditMode: true },
    })

    await waitFor(() => {
      expect(screen.getAllByText('Mock Save').length).toBeGreaterThan(0)
    })

    fireEvent.click(screen.getAllByText('Mock Save')[0])

    await waitFor(() => {
      expect(screen.getAllByText('返回管理後台').length).toBeGreaterThan(0)
    })

    fireEvent.click(screen.getAllByText('返回管理後台')[0])

    expect(mockNavigate).toHaveBeenCalledWith('/admin/newsletters/id/11111111-1111-1111-1111-111111111111', {
      state: { successMessage: '文章已保存' },
    })
  })

  it('should show sidebar back-to-admin link for admin-initiated entry', async () => {
    renderPage({
      pathname: '/newsletter/11111111-1111-1111-1111-111111111111',
      state: { focusArticleId: 'article-1', startInEditMode: true },
    })

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '返回後台' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: '返回後台' }))

    expect(mockNavigate).toHaveBeenCalledWith('/admin/newsletters/id/11111111-1111-1111-1111-111111111111', {
      state: { successMessage: '文章已保存' },
    })
  })
})
