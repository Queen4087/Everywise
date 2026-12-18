import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import everwiseLogoLight from '@/assets/branding/everwise-logo-light.svg';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { resetPassword } from '@/services/auth.service';
import { extractApiErrorMessage } from '@/services/apiClient';

const schema = z.object({
  token: z.string().min(32, 'Enter a valid reset token.'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
});

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const [done, setDone] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<{ token: string; newPassword: string }>({
    resolver: zodResolver(schema),
    defaultValues: { token: searchParams.get('token') ?? '' },
  });

  const onSubmit = async (values: { token: string; newPassword: string }) => {
    setError(null);
    try {
      await resetPassword(values);
      setDone(true);
    } catch (err) {
      setError(extractApiErrorMessage(err));
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-everwise-bg px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-3">
          <img src={everwiseLogoLight} alt="Everwise" className="h-9 w-auto" />
          <CardTitle className="font-display text-xl font-bold">Choose a new password</CardTitle>
        </CardHeader>
        <CardContent>
          {done ? (
            <div className="space-y-4">
              <p className="rounded-lg bg-everwise-mint p-3 text-sm text-[#0B6B58]">
                Your password has been updated and older sessions have been revoked.
              </p>
              <Button asChild className="w-full">
                <Link to="/login">Sign in now</Link>
              </Button>
            </div>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
              {error && (
                <div className="rounded-lg bg-red-50 p-3 text-sm text-everwise-error">{error}</div>
              )}
              <div className="space-y-1.5">
                <label htmlFor="token" className="text-sm font-medium">
                  Reset token
                </label>
                <input
                  id="token"
                  {...register('token')}
                  className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm"
                />
                {errors.token && (
                  <p className="text-xs text-everwise-error">{errors.token.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <label htmlFor="newPassword" className="text-sm font-medium">
                  New password
                </label>
                <input
                  id="newPassword"
                  type="password"
                  {...register('newPassword')}
                  className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm"
                />
                {errors.newPassword && (
                  <p className="text-xs text-everwise-error">{errors.newPassword.message}</p>
                )}
              </div>
              <Button type="submit" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? 'Updating...' : 'Update password'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
