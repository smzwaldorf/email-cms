import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AnalyticsDashboardPage } from '@/pages/AnalyticsDashboardPage';
import { AnalyticsProvider } from '@/context/AnalyticsContext';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as useAnalyticsQuery from '@/hooks/useAnalyticsQuery';
import React from 'react';

// Mock newsletter UUIDs
const mockNewsletterId1 = '11111111-1111-1111-1111-111111111111';
const mockNewsletterId2 = '22222222-2222-2222-2222-222222222222';

// Mock Hooks (Simplified for persistence verification)
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'admin', role: 'admin', roles: ['admin'], teacherClassIds: [] }, isAuthenticated: true }),
}))

vi.mock('@/hooks/useAnalyticsQuery', () => ({
    useAvailableWeeks: vi.fn(() => ({ 
        weeks: [
          { id: mockNewsletterId1, week_number: '2025-W01', release_date: '2025-01-01' }, 
          { id: mockNewsletterId2, week_number: '2024-W52', release_date: '2024-12-25' }
        ],
        loading: false 
    })),
    // Other hooks need to return valid objects to prevent crash
    useNewsletterMetrics: vi.fn(() => ({ metrics: null, loading: false, refreshing: false, refetch: vi.fn() })),
    useTrendStats: vi.fn(() => ({ trend: [], loading: false, refreshing: false, refetch: vi.fn() })),
    useClassEngagement: vi.fn(() => ({ data: [], loading: false, refreshing: false, refetch: vi.fn() })),
    useArticleStats: vi.fn(() => ({ stats: [], loading: false, refreshing: false, refetch: vi.fn() })),
    useTopicHotness: vi.fn(() => ({ hotness: [], refreshing: false, refetch: vi.fn() })),
    useGenerateSnapshots: vi.fn(() => ({ generate: vi.fn(), generating: false })),
    useAllClasses: vi.fn(() => ({ classes: [], loading: false }))
}));

// Mock AdminLayout
vi.mock('@/components/admin/AdminLayout', () => ({
    AdminLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>
}));

// Mock Components to avoid rendering noise
vi.mock('@/components/analytics/KPICard', () => ({ KPICard: () => <div>KPI</div> }));
vi.mock('@/components/analytics/TrendChart', () => ({ TrendChart: () => <div>TrendChart</div> }));

describe('Analytics Persistence', () => {
    it('persists state when navigating away and back (simulated)', async () => {
        const queryClient = new QueryClient();
        
        // Component to toggle visibility
        const TestApp = () => {
            const [showDashboard, setShowDashboard] = React.useState(true);
            return (
                <QueryClientProvider client={queryClient}>
                    <AnalyticsProvider>
                        <BrowserRouter>
                            {showDashboard ? (
                                <AnalyticsDashboardPage />
                            ) : (
                                <button onClick={() => setShowDashboard(true)}>返回儀表板</button>
                            )}
                             {showDashboard && (
                                <button onClick={() => setShowDashboard(false)}>Go Away</button>
                            )}
                        </BrowserRouter>
                    </AnalyticsProvider>
                </QueryClientProvider>
            );
        };

        render(<TestApp />);

        // 1. Initial State: Dashboard visible.
        const selects = await screen.findAllByRole('combobox');
        const weekSelect = selects[1];
        
        // Change to newsletter ID for 2024-W52
        fireEvent.change(weekSelect, { target: { value: mockNewsletterId2 } });

        // 2. Click "Go Away" to unmount Dashboard (but keep Provider)
        fireEvent.click(screen.getByText('Go Away'));
        
        await waitFor(() => {
            expect(screen.queryByText('分析儀表板')).not.toBeInTheDocument();
        });

        // 3. Click "Back to Dashboard" to remount
        fireEvent.click(screen.getByText('返回儀表板'));

        // 4. Verify the newsletter ID is still selected (hook called with it)
        // Since we are checking if the component *remembers* the state on mount.
        await waitFor(() => {
             // The most recent call should be with the persisted newsletter ID (UUID)
             expect(useAnalyticsQuery.useNewsletterMetrics).toHaveBeenLastCalledWith(mockNewsletterId2, expect.anything(), 'resend');
        });
    });

    it('persists liveUpdate state when navigating away and back', async () => {
        const queryClient = new QueryClient();
        
        // Component to toggle visibility
        const TestApp = () => {
            const [showDashboard, setShowDashboard] = React.useState(true);
            return (
                <QueryClientProvider client={queryClient}>
                    <AnalyticsProvider>
                        <BrowserRouter>
                            {showDashboard ? (
                                <AnalyticsDashboardPage />
                            ) : (
                                <button onClick={() => setShowDashboard(true)}>返回儀表板</button>
                            )}
                             {showDashboard && (
                                <button onClick={() => setShowDashboard(false)}>Go Away</button>
                            )}
                        </BrowserRouter>
                    </AnalyticsProvider>
                </QueryClientProvider>
            );
        };

        render(<TestApp />);

        // 1. Enable live update
        const liveBtn = screen.getByTitle('啟用即時更新（每 5 秒）');
        fireEvent.click(liveBtn);
        
        // Verify it's now enabled
        expect(screen.getByTitle('停用即時更新')).toBeInTheDocument();

        // 2. Click "Go Away" to unmount Dashboard (but keep Provider)
        fireEvent.click(screen.getByText('Go Away'));
        
        await waitFor(() => {
            expect(screen.queryByText('分析儀表板')).not.toBeInTheDocument();
        });

        // 3. Click "Back to Dashboard" to remount
        fireEvent.click(screen.getByText('返回儀表板'));

        // 4. Verify liveUpdate is still enabled (button should show "Disable")
        await waitFor(() => {
            expect(screen.getByTitle('停用即時更新')).toBeInTheDocument();
        });
    });
});
