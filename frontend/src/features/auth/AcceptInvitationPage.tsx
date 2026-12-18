import * as React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import everwiseLogoLight from '@/assets/branding/everwise-logo-light.svg';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { extractApiErrorMessage } from '@/services/apiClient';
import { acceptInvitation } from '@/services/business.service';

export function AcceptInvitationPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const { isAuthenticated, isLoading, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [status, setStatus] = React.useState<'idle' | 'submitting' | 'accepted' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  const handleAccept = async () => {
    setStatus('submitting');
    setErrorMessage(null);
    try {
      await acceptInvitation(token);
      await refreshProfile();
      setStatus('accepted');
      setTimeout(() => navigate('/dashboard', { replace: true }), 1200);
    } catch (err) {
      setStatus('error');
      setErrorMessage(extractApiErrorMessage(err, 'Unable to accept invitation.'));
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-everwise-bg text-sm text-everwise-muted">
        Checking invitation...
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-everwise-bg px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-3">
          <img src={everwiseLogoLight} alt="Everwise" className="h-9 w-auto" />
          <CardTitle className="font-display text-xl font-bold">Join Business Team</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!token ? (
            <p className="text-sm text-everwise-error">No invitation token found in URL.</p>
          ) : !isAuthenticated ? (
            <div className="space-y-3">
              <p className="text-sm text-everwise-muted">
                Sign in or create an Everwise account using the invited email address to accept.
              </p>
              <div className="flex gap-2">
                <Button asChild className="flex-1">
                  <Link
                    to={`/login`}
                    state={{ from: `/accept-invitation?token=${encodeURIComponent(token)}` }}
                  >
                    Sign in
                  </Link>
                </Button>
                <Button asChild variant="outline" className="flex-1">
                  <Link
                    to={`/register?redirect=${encodeURIComponent(`/accept-invitation?token=${token}`)}`}
                  >
                    Register
                  </Link>
                </Button>
              </div>
            </div>
          ) : status === 'accepted' ? (
            <div className="flex items-center gap-2 rounded-lg bg-everwise-mint p-3 text-sm text-[#0B6B58]">
              <CheckCircle2 className="h-4 w-4" />
              Invitation accepted! Redirecting to workspace...
            </div>
          ) : (
            <div className="space-y-3">
              {errorMessage && (
                <div className="rounded-lg bg-red-50 p-3 text-sm text-everwise-error">
                  {errorMessage}
                </div>
              )}
              <p className="text-sm text-everwise-muted">
                Confirm joining the business team with your signed-in account.
              </p>
              <Button
                onClick={() => void handleAccept()}
                className="w-full"
                disabled={status === 'submitting'}
              >
                {status === 'submitting' ? 'Joining...' : 'Accept Invitation'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
