import { useQuery } from '@tanstack/react-query';
import { Activity, Database, Server, Cpu, ShieldCheck } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { fetchBackendReadiness, type DependencyHealth } from '@/services/health.service';

function statusBadge(status?: DependencyHealth['status']) {
  if (status === 'ok') return <Badge variant="success">Connected</Badge>;
  if (status === 'unavailable') return <Badge variant="warning">Unavailable</Badge>;
  return <Badge variant="error">Offline / Error</Badge>;
}

export function FoundationStatusPage() {
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['backend-readiness'],
    queryFn: fetchBackendReadiness,
    retry: 1,
  });

  return (
    <AppShell onRefreshHealth={() => void refetch()} isRefreshing={isFetching}>
      <div className="space-y-6">
        <div className="rounded-2xl bg-navy-deep p-6 text-white shadow-sm sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-wider text-everwise-teal">
            Everwise AI Platform
          </p>
          <h1 className="mt-2 font-display text-2xl font-bold sm:text-3xl">
            Make every business decision smarter.
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-300">
            Phase 1 project foundation is active. Live infrastructure diagnostics below report real
            connectivity across the NestJS core API, PostgreSQL database, Redis queue store, and
            isolated Python AI sidecar.
          </p>
        </div>

        {isLoading && (
          <Card>
            <CardContent className="py-8 text-sm text-everwise-muted">
              Checking backend readiness...
            </CardContent>
          </Card>
        )}

        {isError && (
          <Card className="border-everwise-error/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-everwise-error">
                <Activity className="h-5 w-5" />
                Backend API Unreachable
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-everwise-muted">
              {error instanceof Error ? error.message : 'Unable to reach /api/v1/health/ready.'}
              <p className="mt-2 text-xs">
                Ensure PostgreSQL, Redis, and the NestJS backend are running (see SETUP_GUIDE.md).
              </p>
            </CardContent>
          </Card>
        )}

        {data && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm">NestJS Core API</CardTitle>
                <Server className="h-4 w-4 text-everwise-teal" />
              </CardHeader>
              <CardContent className="space-y-2">
                {statusBadge(data.status === 'ok' ? 'ok' : 'error')}
                <p className="text-xs text-everwise-muted">Version {data.version}</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm">PostgreSQL</CardTitle>
                <Database className="h-4 w-4 text-everwise-teal" />
              </CardHeader>
              <CardContent className="space-y-2">
                {statusBadge(data.dependencies.postgres.status)}
                <p className="tabular-nums text-xs text-everwise-muted">
                  {data.dependencies.postgres.latencyMs !== undefined
                    ? `Latency: ${data.dependencies.postgres.latencyMs} ms`
                    : data.dependencies.postgres.detail ?? 'Checking'}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm">Redis + BullMQ</CardTitle>
                <ShieldCheck className="h-4 w-4 text-everwise-teal" />
              </CardHeader>
              <CardContent className="space-y-2">
                {statusBadge(data.dependencies.redis.status)}
                <p className="tabular-nums text-xs text-everwise-muted">
                  {data.dependencies.redis.latencyMs !== undefined
                    ? `Latency: ${data.dependencies.redis.latencyMs} ms`
                    : data.dependencies.redis.detail ?? 'Checking'}
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm">Python AI Sidecar</CardTitle>
                <Cpu className="h-4 w-4 text-everwise-teal" />
              </CardHeader>
              <CardContent className="space-y-2">
                {statusBadge(data.dependencies.aiService.status)}
                <p className="tabular-nums text-xs text-everwise-muted">
                  {data.dependencies.aiService.latencyMs !== undefined
                    ? `Latency: ${data.dependencies.aiService.latencyMs} ms`
                    : data.dependencies.aiService.detail ?? 'Isolated sidecar'}
                </p>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </AppShell>
  );
}
