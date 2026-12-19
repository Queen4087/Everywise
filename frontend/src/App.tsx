import * as React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '@/features/auth/AuthContext';
import { GuestOnlyRoute, PermissionRoute, ProtectedRoute } from '@/routes/ProtectedRoute';

const AcceptInvitationPage = React.lazy(() =>
  import('@/features/auth/AcceptInvitationPage').then((m) => ({ default: m.AcceptInvitationPage })),
);
const ForgotPasswordPage = React.lazy(() =>
  import('@/features/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })),
);
const LoginPage = React.lazy(() =>
  import('@/features/auth/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = React.lazy(() =>
  import('@/features/auth/RegisterPage').then((m) => ({ default: m.RegisterPage })),
);
const ResetPasswordPage = React.lazy(() =>
  import('@/features/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage })),
);
const AccountingPage = React.lazy(() =>
  import('@/features/accounting/AccountingPage').then((m) => ({ default: m.AccountingPage })),
);
const AiAssistantPage = React.lazy(() =>
  import('@/features/ai/AiAssistantPage').then((m) => ({ default: m.AiAssistantPage })),
);
const ForecastsPage = React.lazy(() =>
  import('@/features/ai/ForecastsPage').then((m) => ({ default: m.ForecastsPage })),
);
const BranchesPage = React.lazy(() =>
  import('@/features/branches/BranchesPage').then((m) => ({ default: m.BranchesPage })),
);
const CashFlowPage = React.lazy(() =>
  import('@/features/cash-flow/CashFlowPage').then((m) => ({ default: m.CashFlowPage })),
);
const WorkspaceOverviewPage = React.lazy(() =>
  import('@/features/dashboard/WorkspaceOverviewPage').then((m) => ({ default: m.WorkspaceOverviewPage })),
);
const DocumentsPage = React.lazy(() =>
  import('@/features/documents/DocumentsPage').then((m) => ({ default: m.DocumentsPage })),
);
const InventoryPage = React.lazy(() =>
  import('@/features/inventory/InventoryPage').then((m) => ({ default: m.InventoryPage })),
);
const OnboardingWizardPage = React.lazy(() =>
  import('@/features/onboarding/OnboardingWizardPage').then((m) => ({ default: m.OnboardingWizardPage })),
);
const PartiesPage = React.lazy(() =>
  import('@/features/parties/PartiesPage').then((m) => ({ default: m.PartiesPage })),
);
const PurchasesPage = React.lazy(() =>
  import('@/features/purchases/PurchasesPage').then((m) => ({ default: m.PurchasesPage })),
);
const ReportsPage = React.lazy(() =>
  import('@/features/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const SalesPage = React.lazy(() =>
  import('@/features/sales/SalesPage').then((m) => ({ default: m.SalesPage })),
);
const SettingsPage = React.lazy(() =>
  import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const TeamPage = React.lazy(() =>
  import('@/features/team/TeamPage').then((m) => ({ default: m.TeamPage })),
);
const TransactionsPage = React.lazy(() =>
  import('@/features/transactions/TransactionsPage').then((m) => ({ default: m.TransactionsPage })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

function PageLoader() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-everwise-bg text-sm text-everwise-muted dark:bg-[#0B1528]">
      Loading Everwise...
    </div>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <React.Suspense fallback={<PageLoader />}>
            <Routes>
              <Route element={<GuestOnlyRoute />}>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />
              </Route>

              <Route path="/accept-invitation" element={<AcceptInvitationPage />} />

              <Route element={<ProtectedRoute requireBusiness={false} />}>
                <Route path="/onboarding" element={<OnboardingWizardPage />} />
              </Route>

              <Route element={<ProtectedRoute requireBusiness={true} />}>
                <Route path="/dashboard" element={<WorkspaceOverviewPage />} />
                <Route
                  path="/sales"
                  element={
                    <PermissionRoute permission="sales:read">
                      <SalesPage />
                    </PermissionRoute>
                  }
                />
                <Route
                  path="/purchases"
                  element={
                    <PermissionRoute permission="purchases:read">
                      <PurchasesPage />
                    </PermissionRoute>
                  }
                />
                <Route path="/inventory" element={<InventoryPage />} />
                <Route
                  path="/parties"
                  element={
                    <PermissionRoute permission="customers:read_balance">
                      <PartiesPage />
                    </PermissionRoute>
                  }
                />
                <Route
                  path="/documents"
                  element={
                    <PermissionRoute permission="documents:upload">
                      <DocumentsPage />
                    </PermissionRoute>
                  }
                />
                <Route
                  path="/transactions"
                  element={
                    <PermissionRoute permission="transactions:read">
                      <TransactionsPage />
                    </PermissionRoute>
                  }
                />
                <Route
                  path="/cash-flow"
                  element={
                    <PermissionRoute permission="transactions:read">
                      <CashFlowPage />
                    </PermissionRoute>
                  }
                />
                <Route
                  path="/reports"
                  element={
                    <PermissionRoute permission="reports:read">
                      <ReportsPage />
                    </PermissionRoute>
                  }
                />
                <Route
                  path="/ai"
                  element={
                    <PermissionRoute permission="ai:assistant:query">
                      <AiAssistantPage />
                    </PermissionRoute>
                  }
                />
                <Route
                  path="/forecasts"
                  element={
                    <PermissionRoute permission="ai:forecasts:read">
                      <ForecastsPage />
                    </PermissionRoute>
                  }
                />
                <Route
                  path="/accounting"
                  element={
                    <PermissionRoute permission="accounting:statements:read">
                      <AccountingPage />
                    </PermissionRoute>
                  }
                />
                <Route
                  path="/branches"
                  element={
                    <PermissionRoute permission="branch:read">
                      <BranchesPage />
                    </PermissionRoute>
                  }
                />
                <Route
                  path="/team"
                  element={
                    <PermissionRoute permission="team:read">
                      <TeamPage />
                    </PermissionRoute>
                  }
                />
                <Route path="/settings" element={<SettingsPage />} />
              </Route>

              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
          </React.Suspense>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
