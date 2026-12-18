import * as React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import everwiseLogoLight from '@/assets/branding/everwise-logo-light.svg';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { extractApiErrorMessage } from '@/services/apiClient';

const registerSchema = z.object({
  fullName: z.string().min(2, 'Full name must be at least 2 characters.'),
  email: z.string().email('Enter a valid email address.'),
  phone: z.string().optional(),
  password: z.string().min(8, 'Password must be at least 8 characters.'),
});

type RegisterValues = z.infer<typeof registerSchema>;

export function RegisterPage() {
  const { register: registerAccount } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
  });

  const redirect = searchParams.get('redirect');

  const onSubmit = async (values: RegisterValues) => {
    setSubmitError(null);
    try {
      await registerAccount(values);
      navigate(redirect || '/onboarding', { replace: true });
    } catch (err) {
      setSubmitError(extractApiErrorMessage(err, 'Unable to create account.'));
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-everwise-bg px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-3">
          <img src={everwiseLogoLight} alt="Everwise" className="h-9 w-auto" />
          <CardTitle className="font-display text-2xl font-bold">Create your Everwise account</CardTitle>
          <p className="text-sm text-everwise-muted">
            Start managing your business finances with clarity.
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            {submitError && (
              <div
                role="alert"
                className="rounded-lg border border-everwise-error/30 bg-red-50 px-3 py-2 text-sm text-everwise-error"
              >
                {submitError}
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="fullName" className="text-sm font-medium">
                Full name
              </label>
              <input
                id="fullName"
                placeholder="Abebe Bikila"
                {...register('fullName')}
                className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm focus:border-everwise-teal focus:outline-none"
              />
              {errors.fullName && (
                <p className="text-xs text-everwise-error">{errors.fullName.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="email" className="text-sm font-medium">
                Work email
              </label>
              <input
                id="email"
                type="email"
                placeholder="abebe@store.et"
                {...register('email')}
                className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm focus:border-everwise-teal focus:outline-none"
              />
              {errors.email && (
                <p className="text-xs text-everwise-error">{errors.email.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="phone" className="text-sm font-medium">
                Phone number <span className="text-xs text-everwise-muted">(optional)</span>
              </label>
              <input
                id="phone"
                placeholder="+251 911 223 344"
                {...register('phone')}
                className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm focus:border-everwise-teal focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="password" className="text-sm font-medium">
                Password
              </label>
              <input
                id="password"
                type="password"
                {...register('password')}
                className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm focus:border-everwise-teal focus:outline-none"
              />
              {errors.password && (
                <p className="text-xs text-everwise-error">{errors.password.message}</p>
              )}
            </div>

            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? 'Creating account...' : 'Create account'}
            </Button>

            <p className="text-center text-sm text-everwise-muted">
              Already have an account?{' '}
              <Link to="/login" className="font-semibold text-[#0E9B86] hover:underline">
                Sign in
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
