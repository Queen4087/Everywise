import * as React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Building2,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PlusCircle,
  Settings,
  Sun,
  Users,
  X,
} from 'lucide-react';
import everwiseLogoDark from '@/assets/branding/everwise-logo-dark.svg';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/AuthContext';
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

  const { data: branches = [] } = useQuery({
    queryKey: ['branches', activeBusinessId],
    queryFn: listBranches,
    enabled: Boolean(activeBusinessId),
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
                  {item.label}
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
                      {item.label}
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
