import * as React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRight,
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  Building2,
  Calendar,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PackagePlus,
  PlusCircle,
  ScanText,
  Settings,
  ShoppingBag,
  Sparkles,
  Sun,
  TrendingUp,
  UserSquare2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import everwiseLogoDark from '@/assets/branding/everwise-logo-dark.svg';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/AuthContext';
import { gregorianToEthiopian } from '@/lib/ethiopianCalendar';
import { type AppLocale, translateNavLabel } from '@/lib/i18n';
import { apiClient } from '@/services/apiClient';
import { listBranches } from '@/services/business.service';

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    user,
    activeBusinessId,
    activeMembership,
    activeBranchId,
    setActiveBusinessId,
    setActiveBranchId,
    hasPermission,
    logout,
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [dark, setDark] = React.useState(false);
  const [mobileNavOpen, setMobileNavOpen] = React.useState(false);
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [locale, setLocale] = React.useState<AppLocale>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('everwise_locale') : null;
    return saved === 'am' || saved === 'om' ? saved : 'en';
  });
  const ethToday = React.useMemo(
    () => gregorianToEthiopian(new Date().toISOString().slice(0, 10)),
    [],
  );

  const changeLocale = (next: AppLocale) => {
    setLocale(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('everwise_locale', next);
    }
  };

  const { data: branches = [] } = useQuery({
    queryKey: ['branches', activeBusinessId],
    queryFn: listBranches,
    enabled: Boolean(activeBusinessId),
  });

  const { data: notifications = [] } = useQuery({
    queryKey: ['nav-insights', activeBusinessId],
    queryFn: async () =>
      (
        await apiClient.get<
          Array<{
            id: string;
            title: string;
            summary: string;
            severity: string;
            supportingRoute: string | null;
          }>
        >('/insights')
      ).data,
    enabled: Boolean(activeBusinessId) && hasPermission('ai:forecasts:read'),
    staleTime: 60_000,
  });

  const toggleTheme = () => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      return next;
    });
  };

  const navItems = [
    { to: '/dashboard', label: 'Overview', icon: LayoutDashboard, show: true },
    { to: '/sales', label: 'Sales', icon: ShoppingBag, show: hasPermission('sales:read') },
    { to: '/purchases', label: 'Purchases', icon: PackagePlus, show: hasPermission('purchases:read') },
    { to: '/inventory', label: 'Inventory', icon: Boxes, show: true },
    {
      to: '/parties',
      label: 'Customers & AR/AP',
      icon: UserSquare2,
      show: hasPermission('customers:read_balance'),
    },
    {
      to: '/documents',
      label: 'Receipts (OCR)',
      icon: ScanText,
      show: hasPermission('documents:upload'),
    },
    {
      to: '/transactions',
      label: 'Transactions',
      icon: ArrowLeftRight,
      show: hasPermission('transactions:read'),
    },
    {
      to: '/cash-flow',
      label: 'Cash Flow',
      icon: Wallet,
      show: hasPermission('transactions:read'),
    },
    {
      to: '/reports',
      label: 'Reports',
      icon: BarChart3,
      show: hasPermission('reports:read'),
    },
    {
      to: '/ai',
      label: 'Everwise AI',
      icon: Sparkles,
      show: hasPermission('ai:assistant:query'),
    },
    {
      to: '/forecasts',
      label: 'Forecasting',
      icon: TrendingUp,
      show: hasPermission('ai:forecasts:read'),
    },
    {
      to: '/accounting',
      label: 'Accounting',
      icon: BookOpen,
      show: hasPermission('accounting:statements:read'),
    },
    { to: '/branches', label: 'Branches', icon: GitBranch, show: hasPermission('branch:read') },
    { to: '/team', label: 'Team', icon: Users, show: hasPermission('team:read') },
    {
      to: '/settings',
      label: 'Settings',
      icon: Settings,
      show: hasPermission('business:read') || Boolean(user),
    },
  ].filter((item) => item.show);

  const handleSignOut = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-screen bg-everwise-bg text-everwise-text dark:bg-[#0B1528] dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 flex-col justify-between bg-navy-deep p-5 text-white lg:flex">
        <div className="space-y-8">
          <Link to="/dashboard" className="block">
            <img src={everwiseLogoDark} alt="Everwise" className="h-9 w-auto" />
          </Link>

          <nav className="space-y-1.5" aria-label="Main navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = location.pathname === item.to;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                    active
                      ? 'bg-navy-dark text-everwise-teal'
                      : 'text-slate-300 hover:bg-navy-dark/70 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {translateNavLabel(item.label, locale)}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 border-t border-slate-800 pt-4">
          {activeMembership && (
            <div className="rounded-xl bg-navy-dark p-3 text-xs">
              <p className="font-semibold text-white">{activeMembership.business.name}</p>
              <p className="mt-0.5 text-slate-400">Role: {activeMembership.role.name}</p>
            </div>
          )}
          <Button
            variant="ghost"
            className="w-full justify-start text-slate-300 hover:bg-navy-dark hover:text-white"
            onClick={() => void handleSignOut()}
          >
            <LogOut className="mr-2 h-4 w-4" />
            Sign out
          </Button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative z-50 flex w-64 flex-col justify-between bg-navy-deep p-5 text-white">
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <img src={everwiseLogoDark} alt="Everwise" className="h-8 w-auto" />
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Close navigation"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="space-y-1">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = location.pathname === item.to;
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileNavOpen(false)}
                      className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium ${
                        active ? 'bg-navy-dark text-everwise-teal' : 'text-slate-300'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      {translateNavLabel(item.label, locale)}
                    </Link>
                  );
                })}
              </nav>
            </div>
            <Button
              variant="ghost"
              className="justify-start text-slate-300"
              onClick={() => void handleSignOut()}
            >
              <LogOut className="mr-2 h-4 w-4" />
              Sign out
            </Button>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b border-everwise-border bg-white/95 px-4 backdrop-blur dark:border-[#233856] dark:bg-navy-deep/95 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="rounded-lg p-1.5 hover:bg-everwise-bg lg:hidden"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>

            {user && user.businesses.length > 0 && (
              <div className="flex items-center gap-2">
                <Building2 className="hidden h-4 w-4 text-everwise-teal sm:block" />
                <select
                  aria-label="Switch business"
                  value={activeBusinessId ?? ''}
                  onChange={(e) => setActiveBusinessId(e.target.value)}
                  className="h-9 rounded-lg border border-everwise-border bg-white px-2.5 text-xs font-medium dark:border-[#233856] dark:bg-navy-dark"
                >
                  {user.businesses.map((m) => (
                    <option key={m.business.id} value={m.business.id}>
                      {m.business.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {branches.length > 0 && (
              <select
                aria-label="Filter branch"
                value={activeBranchId}
                onChange={(e) => setActiveBranchId(e.target.value)}
                className="h-9 rounded-lg border border-everwise-border bg-white px-2.5 text-xs font-medium dark:border-[#233856] dark:bg-navy-dark"
              >
                {activeMembership?.allBranches && (
                  <option value="ALL">All Branches (Consolidated)</option>
                )}
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2">
            {ethToday && (
              <span
                title="Ethiopian Calendar Date"
                className="hidden items-center gap-1 rounded-lg border border-everwise-border bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-everwise-muted xl:inline-flex dark:border-[#233856] dark:bg-navy-dark"
              >
                <Calendar className="h-3.5 w-3.5 text-everwise-teal" />
                {ethToday.formatted}
              </span>
            )}
            <div className="relative">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setNotifOpen((p) => !p)}
                aria-label="Open notifications"
                className="relative"
              >
                <Bell className="h-4 w-4" />
                {notifications.length > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-everwise-teal px-1 text-[9px] font-bold text-navy-deep">
                    {notifications.length > 9 ? '9+' : notifications.length}
                  </span>
                )}
              </Button>
              {notifOpen && (
                <div className="absolute right-0 top-11 z-50 w-80 rounded-xl border border-everwise-border bg-white p-3 shadow-lg dark:border-[#233856] dark:bg-navy-deep">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold">Alerts &amp; Insights</span>
                    <button
                      type="button"
                      className="text-[11px] text-everwise-muted hover:text-everwise-teal"
                      onClick={() => setNotifOpen(false)}
                    >
                      Close
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="py-4 text-center text-xs text-everwise-muted">
                      All caught up — no active alerts.
                    </p>
                  ) : (
                    <div className="max-h-72 space-y-2 overflow-y-auto">
                      {notifications.slice(0, 6).map((n) => (
                        <div
                          key={n.id}
                          className="rounded-lg border border-everwise-border p-2.5 text-xs dark:border-[#233856]"
                        >
                          <p className="font-semibold">{n.title}</p>
                          <p className="mt-0.5 text-everwise-muted">{n.summary}</p>
                          {n.supportingRoute && (
                            <Link
                              to={n.supportingRoute}
                              onClick={() => setNotifOpen(false)}
                              className="mt-1 inline-block text-[11px] font-medium text-everwise-teal hover:underline"
                            >
                              View details →
                            </Link>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            <select
              aria-label="Select language"
              value={locale}
              onChange={(e) => changeLocale(e.target.value as AppLocale)}
              className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-xs font-medium dark:border-[#233856] dark:bg-navy-dark"
            >
              <option value="en">EN</option>
              <option value="am">አማ</option>
              <option value="om">OM</option>
            </select>
            <Button
              variant="outline"
              size="sm"
              className="hidden sm:inline-flex"
              onClick={() => navigate('/onboarding')}
            >
              <PlusCircle className="mr-1.5 h-3.5 w-3.5" />
              New Business
            </Button>
            <Button variant="ghost" size="sm" onClick={toggleTheme} aria-label="Toggle color theme">
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <span className="hidden text-xs font-medium text-everwise-muted md:inline">
              {user?.fullName}
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
