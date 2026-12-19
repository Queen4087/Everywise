import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  ArrowRight,
  Cpu,
  Database,
  Landmark,
  Receipt,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { formatCurrency } from '@/lib/format';
import { t, useAppLocale } from '@/lib/i18n';
import { getDashboardOverview } from '@/services/finance.service';
import { fetchBackendReadiness, type DependencyHealth } from '@/services/health.service';

function statusBadge(status?: DependencyHealth['status']) {
  if (status === 'ok') return <Badge variant="success">Connected</Badge>;
  if (status === 'unavailable') return <Badge variant="warning">Unavailable</Badge>;
  return <Badge variant="error">Offline</Badge>;
}

export function WorkspaceOverviewPage() {
  const { activeMembership, activeBusinessId, activeBranchId, hasPermission } = useAuth();
  const [locale] = useAppLocale();
  const currency = activeMembership?.business.baseCurrency ?? 'ETB';
  const branchParam = activeBranchId !== 'ALL' ? activeBranchId : undefined;

  const { data: health } = useQuery({
    queryKey: ['backend-readiness'],
    queryFn: fetchBackendReadiness,
    retry: 1,
  });

  const { data: overview } = useQuery({
    queryKey: ['dashboard-overview', activeBusinessId, branchParam],
    queryFn: () => getDashboardOverview({ branchId: branchParam }),
    enabled: Boolean(activeBusinessId),
  });

  const chartData = (overview?.monthlyTrend ?? []).map((m) => ({
    month: m.month,
    Revenue: Number(m.revenue),
    Expenses: Number(m.expenses),
    Profit: Number(m.profit),
  }));

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-navy-deep p-6 text-white shadow-sm">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-everwise-teal">
              {activeMembership?.business.businessType ?? 'Everwise SME Workspace'}
            </p>
            <h1 className="mt-1.5 font-display text-2xl font-bold">
              {activeMembership?.business.name ?? 'Everwise Workspace'}
            </h1>
            <p className="mt-1 text-sm text-slate-300">
              {t('dashboardSubtitle', locale)} ({currency}).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {hasPermission('transactions:create') && (
              <Button asChild size="sm">
                <Link to="/transactions">
                  {t('recordTransaction', locale)} <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                </Link>
              </Button>
            )}
            {hasPermission('reports:read') && (
              <Button asChild size="sm" variant="outline" className="border-slate-600 text-white hover:bg-navy-dark">
                <Link to="/reports">{t('viewStatements', locale)}</Link>
              </Button>
            )}
          </div>
        </div>

        {/* Live GL-Backed KPI Row */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs text-everwise-muted">{t('netRevenue', locale)}</CardTitle>
              <TrendingUp className="h-4 w-4 text-everwise-teal" />
            </CardHeader>
            <CardContent>
              <p className="font-display text-xl font-bold tabular-nums">
                {formatCurrency(overview?.kpis.netRevenue ?? '0', currency)}
              </p>
              <p className="mt-0.5 text-xs text-everwise-muted">
                {t('grossProfit', locale)}: {formatCurrency(overview?.kpis.grossProfit ?? '0', currency)}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs text-everwise-muted">{t('netProfit', locale)}</CardTitle>
              <Receipt className="h-4 w-4 text-everwise-teal" />
            </CardHeader>
            <CardContent>
              <p className="font-display text-xl font-bold tabular-nums">
                {formatCurrency(overview?.kpis.netProfit ?? '0', currency)}
              </p>
              <p className="mt-0.5 text-xs text-everwise-muted">
                {t('margin', locale)}: {overview?.kpis.netMarginPercent ? `${overview.kpis.netMarginPercent}%` : '—'}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs text-everwise-muted">{t('totalLiquidCash', locale)}</CardTitle>
              <Wallet className="h-4 w-4 text-everwise-teal" />
            </CardHeader>
            <CardContent>
              <p className="font-display text-xl font-bold tabular-nums">
                {formatCurrency(overview?.kpis.totalLiquidCash ?? '0', currency)}
              </p>
              <p className="mt-0.5 text-xs text-everwise-muted">
                {t('liquidBreakdown', locale)}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-xs text-everwise-muted">{t('receivablesPayables', locale)}</CardTitle>
              <Landmark className="h-4 w-4 text-everwise-teal" />
            </CardHeader>
            <CardContent>
              <p className="font-mono text-sm font-bold tabular-nums">
                AR {formatCurrency(overview?.kpis.receivablesBalance ?? '0', currency)}
              </p>
              <p className="mt-0.5 font-mono text-xs text-everwise-muted tabular-nums">
                AP {formatCurrency(overview?.kpis.payablesBalance ?? '0', currency)}
              </p>
            </CardContent>
          </Card>
        </div>

        {/* Trend Chart + Recent Transactions */}
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="text-sm">{t('revenueVsExpenses', locale)}</CardTitle>
            </CardHeader>
            <CardContent className="h-64">
              {chartData.length === 0 ? (
                <div className="flex h-full items-center justify-center text-sm text-everwise-muted">
                  Post income or expense transactions to populate your live financial trend.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="Revenue" fill="#2EC4B6" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="Expenses" fill="#0F1F3D" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-sm">Recent Transactions</CardTitle>
              {hasPermission('transactions:read') && (
                <Link to="/transactions" className="text-xs font-medium text-everwise-teal hover:underline">
                  View all
                </Link>
              )}
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              {!overview?.recentTransactions.length ? (
                <p className="text-everwise-muted">No transactions posted yet.</p>
              ) : (
                overview.recentTransactions.slice(0, 6).map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between border-b border-everwise-border/60 pb-2 last:border-0 dark:border-[#233856]"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="truncate font-semibold">{tx.description}</p>
                      <p className="text-everwise-muted">
                        {tx.txDate} • {tx.accountName}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono font-semibold tabular-nums">
                      {formatCurrency(tx.amount, currency)}
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Activity className="h-4 w-4 text-everwise-teal" />
              Platform Connectivity
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <div className="flex items-center justify-between rounded-lg border border-everwise-border p-3 text-sm">
              <span className="flex items-center gap-2">
                <Database className="h-4 w-4 text-everwise-teal" />
                PostgreSQL
              </span>
              {statusBadge(health?.dependencies.postgres.status)}
            </div>
            <div className="flex items-center justify-between rounded-lg border border-everwise-border p-3 text-sm">
              <span className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-everwise-teal" />
                Redis + BullMQ
              </span>
              {statusBadge(health?.dependencies.redis.status)}
            </div>
            <div className="flex items-center justify-between rounded-lg border border-everwise-border p-3 text-sm">
              <span className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-everwise-teal" />
                Python AI Sidecar
              </span>
              {statusBadge(health?.dependencies.aiService.status)}
            </div>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
