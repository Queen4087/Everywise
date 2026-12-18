import * as React from 'react';
import { Moon, Sun, RefreshCw } from 'lucide-react';
import everwiseLogoDark from '@/assets/branding/everwise-logo-dark.svg';
import everwiseLogoLight from '@/assets/branding/everwise-logo-light.svg';
import { Button } from '@/components/ui/button';

interface AppShellProps {
  children: React.ReactNode;
  onRefreshHealth?: () => void;
  isRefreshing?: boolean;
}

export function AppShell({ children, onRefreshHealth, isRefreshing }: AppShellProps) {
  const [dark, setDark] = React.useState(false);

  const toggleTheme = () => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      return next;
    });
  };

  return (
    <div className="min-h-screen bg-everwise-bg text-everwise-text dark:bg-[#0B1528] dark:text-slate-100">
      <header className="sticky top-0 z-20 border-b border-everwise-border bg-white/95 backdrop-blur dark:border-[#233856] dark:bg-navy-deep/95">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <img
              src={dark ? everwiseLogoDark : everwiseLogoLight}
              alt="Everwise"
              className="h-9 w-auto"
            />
            <span className="hidden rounded-full bg-everwise-mint px-2.5 py-0.5 text-xs font-semibold text-[#0B6B58] sm:inline-block">
              Phase 1 Foundation
            </span>
          </div>

          <div className="flex items-center gap-2">
            {onRefreshHealth && (
              <Button variant="outline" size="sm" onClick={onRefreshHealth} disabled={isRefreshing}>
                <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                Refresh Status
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
    </div>
  );
}
