import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AcceptInvitationPage } from '@/features/auth/AcceptInvitationPage';
import { AuthProvider } from '@/features/auth/AuthContext';
import { ForgotPasswordPage } from '@/features/auth/ForgotPasswordPage';
import { LoginPage } from '@/features/auth/LoginPage';
import { RegisterPage } from '@/features/auth/RegisterPage';
import { ResetPasswordPage } from '@/features/auth/ResetPasswordPage';
import { BranchesPage } from '@/features/branches/BranchesPage';
import { WorkspaceOverviewPage } from '@/features/dashboard/WorkspaceOverviewPage';
import { OnboardingWizardPage } from '@/features/onboarding/OnboardingWizardPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { TeamPage } from '@/features/team/TeamPage';
import { GuestOnlyRoute, PermissionRoute, ProtectedRoute } from '@/routes/ProtectedRoute';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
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
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}

export default App;
