import * as React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Lock, Mail } from 'lucide-react';
import everwiseLogoDark from '@/assets/branding/everwise-logo-dark.svg';
import everwiseLogoLight from '@/assets/branding/everwise-logo-light.svg';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { extractApiErrorMessage } from '@/services/apiClient';

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [showPassword, setShowPassword] = React.useState(false);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
  });

  const from = (location.state as { from?: string } | null)?.from || '/dashboard';

  const onSubmit = async (values: LoginFormValues) => {
    setSubmitError(null);
    try {
      const me = await login(values);
      if (me.businesses.length === 0 && !from.startsWith('/accept-invitation')) {
        navigate('/onboarding', { replace: true });
      } else {
        navigate(from, { replace: true });
      }
    } catch (err) {
      setSubmitError(extractApiErrorMessage(err, 'Unable to sign in.'));
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-navy-deep p-12 text-white lg:flex">
        <img src={everwiseLogoDark} alt="Everwise" className="h-10 w-auto self-start" />
        <div className="space-y-4">
          <span className="inline-flex rounded-full bg-[#14243A] px-3 py-1 text-xs font-semibold text-everwise-teal">
            Everwise AI Financial Intelligence
          </span>
          <h1 className="font-display text-4xl font-bold leading-tight">
            Make every business decision smarter.
          </h1>
          <p className="max-w-md text-sm text-slate-300">
            Double-entry accounting, multi-branch operations, FIFO inventory clarity, and AI-backed
            decision insights built for modern SMEs.
          </p>
        </div>
        <p className="text-xs text-slate-400">Everwise Platform • Secure Multi-Tenant Workspace</p>
      </div>

      <div className="flex items-center justify-center bg-everwise-bg px-4 py-12">
        <Card className="w-full max-w-md">
          <CardHeader className="space-y-3">
            <img src={everwiseLogoLight} alt="Everwise" className="h-9 w-auto lg:hidden" />
            <CardTitle className="font-display text-2xl font-bold">Sign in to Everwise</CardTitle>
            <p className="text-sm text-everwise-muted">
              Enter your credentials to access your business workspace.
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
                <label htmlFor="email" className="text-sm font-medium">
                  Email address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-everwise-muted" />
                  <input
                    id="email"
                    type="email"
                    autoComplete="email"
                    placeholder="owner@business.et"
                    {...register('email')}
                    className="h-10 w-full rounded-lg border border-everwise-border bg-white pl-9 pr-3 text-sm focus:border-everwise-teal focus:outline-none"
                  />
                </div>
                {errors.email && (
                  <p className="text-xs text-everwise-error">{errors.email.message}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="password" className="text-sm font-medium">
                    Password
                  </label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-medium text-[#0E9B86] hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-everwise-muted" />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    {...register('password')}
                    className="h-10 w-full rounded-lg border border-everwise-border bg-white pl-9 pr-10 text-sm focus:border-everwise-teal focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label="Toggle password visibility"
                    className="absolute right-3 top-2.5 text-everwise-muted hover:text-everwise-text"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.password && (
                  <p className="text-xs text-everwise-error">{errors.password.message}</p>
                )}
              </div>

              <Button type="submit" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? 'Signing in...' : 'Sign in'}
              </Button>

              <p className="text-center text-sm text-everwise-muted">
                New to Everwise?{' '}
                <Link to="/register" className="font-semibold text-[#0E9B86] hover:underline">
                  Create an account
                </Link>
              </p>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
