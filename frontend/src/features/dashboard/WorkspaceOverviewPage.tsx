import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Activity, Building2, Cpu, Database, GitBranch, ShieldCheck, Users } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { listBranches } from '@/services/business.service';
import { fetchBackendReadiness, type DependencyHealth } from '@/services/health.service';

function statusBadge(status?: DependencyHealth['status']) {
  if (status === 'ok') return <Badge variant="success">Connected</Badge>;
  if (status === 'unavailable') return <Badge variant="warning">Unavailable</Badge>;
  return <Badge variant="error">Offline</Badge>;
}

export function WorkspaceOverviewPage() {
  const { activeMembership, activeBusinessId, hasPermission } = useAuth();

  const { data: health } = useQuery({
    queryKey: ['backend-readiness'],
    queryFn: fetchBackendReadiness,
    retry: 1,
  });

  const { data: branches = [] } = useQuery({
    queryKey: ['branches', activeBusinessId],
    queryFn: listBranches,
    enabled: Boolean(activeBusinessId),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="rounded-2xl bg-navy-deep p-6 text-white shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wider text-everwise-teal">
            {activeMembership?.business.businessType ?? 'Everwise SME Workspace'}
          </p>
          <h1 className="mt-1.5 font-display text-2xl font-bold">
            {activeMembership?.business.name ?? 'Everwise Workspace'}
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-300">
            Authenticated as <span className="font-semibold text-white">{activeMembership?.role.name}</span>.
            Base currency: <span className="font-semibold text-white">{activeMembership?.business.baseCurrency}</span>.
            Double-entry ledger, transactions, and live KPI metrics unlock in Phases 3–4 (no placeholder financial figures are shown).
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-sm">Business & Onboarding</CardTitle>
              <Building2 className="h-4 w-4 text-everwise-teal" />
            </CardHeader>
            <CardContent className="space-y-3">
              <Badge variant={activeMembership?.business.onboardingCompleted ? 'success' : 'warning'}>
                {activeMembership?.business.onboardingCompleted ? 'Setup Complete' : 'Setup Pending'}
              </Badge>
              <div>
                <Button asChild size="sm" variant="outline">
                  <Link to="/settings">Manage Profile & Tax</Link>
                </Button>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-sm">Authorized Branches</CardTitle>
              <GitBranch className="h-4 w-4 text-everwise-teal" />
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="font-display text-2xl font-bold tabular-nums">{branches.length}</p>
              {hasPermission('branch:read') && (
                <Button asChild size="sm" variant="outline">
                  <Link to="/branches">View Branches</Link>
                </Button>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-sm">Role & Access Scope</CardTitle>
              <Users className="h-4 w-4 text-everwise-teal" />
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm font-semibold">{activeMembership?.role.name}</p>
              <p className="text-xs text-everwise-muted">
                {activeMembership?.permissions.length ?? 0} server-enforced permissions
              </p>
              {hasPermission('team:read') && (
                <Button asChild size="sm" variant="outline">
                  <Link to="/team">Manage Team</Link>
                </Button>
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
