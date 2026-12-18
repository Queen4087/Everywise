import * as React from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import everwiseLogoLight from '@/assets/branding/everwise-logo-light.svg';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { forgotPassword } from '@/services/auth.service';
import { extractApiErrorMessage } from '@/services/apiClient';

const schema = z.object({ email: z.string().email('Enter a valid email address.') });

export function ForgotPasswordPage() {
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<{ email: string }>({ resolver: zodResolver(schema) });

  const onSubmit = async (values: { email: string }) => {
    setError(null);
    setNotice(null);
    try {
      const res = await forgotPassword(values.email);
      setNotice(res.message);
    } catch (err) {
      setError(extractApiErrorMessage(err));
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-everwise-bg px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-3">
          <img src={everwiseLogoLight} alt="Everwise" className="h-9 w-auto" />
          <CardTitle className="font-display text-xl font-bold">Reset your password</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            {notice && (
              <div className="rounded-lg bg-everwise-mint p-3 text-sm text-[#0B6B58]">{notice}</div>
            )}
            {error && (
              <div className="rounded-lg bg-red-50 p-3 text-sm text-everwise-error">{error}</div>
            )}
            <div className="space-y-1.5">
              <label htmlFor="email" className="text-sm font-medium">
                Email address
              </label>
              <input
                id="email"
                type="email"
                {...register('email')}
                className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm"
              />
              {errors.email && (
                <p className="text-xs text-everwise-error">{errors.email.message}</p>
              )}
            </div>
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? 'Sending request...' : 'Request reset'}
            </Button>
            <div className="flex justify-between text-xs text-everwise-muted">
              <Link to="/login" className="hover:underline">
                Back to sign in
              </Link>
              <Link to="/reset-password" className="text-[#0E9B86] hover:underline">
                Have a reset token?
              </Link>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
