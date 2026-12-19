import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { App } from './App';
import { formatCurrency } from './lib/format';
import * as authService from './services/auth.service';

describe('Everwise Phase 2 Frontend (Auth, Routing & Formatting)', () => {
  it('formats ETB currency accurately without float rounding issues', () => {
    expect(formatCurrency('450000.0000', 'ETB')).toBe('ETB 450,000.00');
    expect(formatCurrency('85000.125', 'ETB')).toBe('ETB 85,000.13');
  });

  it('redirects unauthenticated visitors to /login and validates form inputs', async () => {
    vi.spyOn(authService, 'refreshSession').mockRejectedValue(new Error('No session'));

    render(<App />);
    expect(await screen.findByText('Sign in to Everwise', {}, { timeout: 10_000 })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByText('Password is required.')).toBeInTheDocument();
  }, 15_000);

  it('shows role-appropriate navigation when authenticated as Business Owner', async () => {
    vi.spyOn(authService, 'refreshSession').mockResolvedValue({
      accessToken: 'jwt-token',
      user: {
        id: 'u1',
        email: 'owner@diredawa.et',
        phone: null,
        fullName: 'Amina Hassan',
        preferredLocale: 'en',
        isPlatformAdmin: false,
      },
    });

    vi.spyOn(authService, 'fetchMe').mockResolvedValue({
      id: 'u1',
      email: 'owner@diredawa.et',
      phone: null,
      fullName: 'Amina Hassan',
      preferredLocale: 'en',
      isPlatformAdmin: false,
      status: 'ACTIVE',
      createdAt: '2026-12-18T00:00:00.000Z',
      businesses: [
        {
          memberId: 'm1',
          business: {
            id: 'biz-1',
            name: 'Dire Dawa General Store',
            businessType: 'Retail Shop',
            baseCurrency: 'ETB',
            countryCode: 'ET',
            timezone: 'Africa/Addis_Ababa',
            fiscalYearStartMonth: 7,
            isDemo: false,
            onboardingCompleted: true,
          },
          role: { id: 'r1', code: 'OWNER', name: 'Business Owner' },
          allBranches: true,
          allowedBranchIds: [],
          permissions: ['branch:read', 'team:read', 'business:read'],
        },
      ],
    });

    window.history.pushState({}, '', '/dashboard');
    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Dire Dawa General Store' }, { timeout: 10_000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Branches' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Team' })).toBeInTheDocument();
  }, 15_000);
});
