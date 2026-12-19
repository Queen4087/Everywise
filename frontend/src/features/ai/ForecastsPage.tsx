import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, CheckCircle2, Package, RefreshCw, ShieldAlert, TrendingUp } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { apiClient, extractApiErrorMessage } from '@/services/apiClient';

interface ForecastRecord {
  id: string;
  forecastType: 'SALES' | 'CASH_FLOW';
  horizonDays: number;
  generatedAt: string;
  pointsJson: Array<{ date: string; predicted: string; lowerBound: string; upperBound: string }>;
  assumptionsText: string;
  modelVersion: { algorithm: string; version: string; metricsJson: Record<string, unknown> };
}

interface AnomalyAlertRecord {
  id: string;
  entityType: string;
  entityId: string;
  anomalyScore: string;
  actualValue: string;
  expectedRangeJson: { low?: string; median?: string; high?: string };
  explanation: string;
  status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' | 'FALSE_POSITIVE';
  detectedAt: string;
  modelVersion: { algorithm: string; version: string };
}

interface ReplenishmentResponse {
  observedDays: number;
  targetCoverDays: number;
  reorderNowCount: number;
  watchCount: number;
  items: Array<{
    productId: string;
    sku: string;
    name: string;
    unit: string;
    quantityOnHand: string;
    minStockLevel: string;
    totalSold: string;
    dailyVelocity: string;
    daysOfCover: string | null;
    suggestedReorderQty: string;
    estimatedReorderCost: string;
    urgency: 'REORDER_NOW' | 'WATCH' | 'HEALTHY';
  }>;
}

export function ForecastsPage() {
  const { activeBusinessId, activeBranchId, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [kind, setKind] = React.useState<'SALES' | 'CASH_FLOW'>('SALES');
  const [err, setErr] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const branchParam = activeBranchId !== 'ALL' ? activeBranchId : undefined;
  const canManageAnomalies = hasPermission('ai:anomalies:manage');

  const { data: replenishment } = useQuery({
    queryKey: ['replenishment', activeBusinessId, branchParam],
    queryFn: async () =>
      (
        await apiClient.get<ReplenishmentResponse>('/forecasting/replenishment', {
          params: { branchId: branchParam, coverDays: 30 },
        })
      ).data,
    enabled: Boolean(activeBusinessId),
  });

  const { data: forecasts = [] } = useQuery({
    queryKey: ['forecasts', activeBusinessId, kind, branchParam],
    queryFn: async () =>
      (await apiClient.get<ForecastRecord[]>(
        kind === 'SALES' ? '/forecasting/sales' : '/forecasting/cash-flow',
        { params: { branchId: branchParam } },
      )).data,
    enabled: Boolean(activeBusinessId),
  });

  const { data: anomalies = [] } = useQuery({
    queryKey: ['anomalies', activeBusinessId],
    queryFn: async () => (await apiClient.get<AnomalyAlertRecord[]>('/anomalies')).data,
    enabled: Boolean(activeBusinessId) && canManageAnomalies,
  });

  const refreshMutation = useMutation({
    mutationFn: () =>
      apiClient.post('/forecasting/refresh', {
        forecastType: kind,
        horizonDays: 30,
        branchId: branchParam,
      }),
    onSuccess: () => {
      setErr(null);
      setNotice('Forecast refreshed from posted General Ledger.');
      void queryClient.invalidateQueries({ queryKey: ['forecasts'] });
    },
    onError: (e) => setErr(extractApiErrorMessage(e)),
  });

  const scanAnomaliesMutation = useMutation({
    mutationFn: async () =>
      (
        await apiClient.post<{
          evaluated: number;
          flagged: number;
          created: number;
          serviceOffline: boolean;
          message?: string;
        }>('/anomalies/scan', { zThreshold: 3.0, branchId: branchParam })
      ).data,
    onSuccess: (res) => {
      setErr(null);
      if (res.serviceOffline) {
        setNotice(res.message ?? 'AI service is currently offline.');
      } else {
        setNotice(
          `Scanned ${res.evaluated} posted expense(s): ${res.flagged} flagged, ${res.created} new alert(s).`,
        );
      }
      void queryClient.invalidateQueries({ queryKey: ['anomalies'] });
    },
    onError: (e) => setErr(extractApiErrorMessage(e)),
  });

  const updateAnomalyMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: AnomalyAlertRecord['status'] }) =>
      apiClient.patch(`/anomalies/${id}`, { status }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['anomalies'] });
    },
    onError: (e) => setErr(extractApiErrorMessage(e)),
  });

  const latest = forecasts[0];
  const metrics = latest?.modelVersion?.metricsJson ?? {};
  const chartData = (latest?.pointsJson ?? []).map((p) => ({
    date: p.date.slice(5),
    Predicted: Number(p.predicted),
    Upper: Number(p.upperBound),
    Lower: Number(p.lowerBound),
  }));

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
              <TrendingUp className="h-6 w-6 text-everwise-teal" />
              ML Forecasting &amp; Trends
            </h1>
            <p className="mt-1 text-sm text-everwise-muted">
              Explainable 30-day Sales &amp; Cash-Flow forecasts with uncertainty intervals and logged WAPE backtest metrics.
            </p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant={kind === 'SALES' ? 'default' : 'outline'} onClick={() => setKind('SALES')}>
              Sales
            </Button>
            <Button size="sm" variant={kind === 'CASH_FLOW' ? 'default' : 'outline'} onClick={() => setKind('CASH_FLOW')}>
              Cash Flow
            </Button>
            <Button size="sm" onClick={() => refreshMutation.mutate()} disabled={refreshMutation.isPending}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              Generate
            </Button>
          </div>
        </div>

        {notice && (
          <p className="flex items-center gap-2 rounded-lg bg-everwise-mint p-3 text-xs text-[#0B6B58]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {notice}
          </p>
        )}
        {err && <p className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{err}</p>}

        {latest && (
          <div className="grid gap-3 sm:grid-cols-4">
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] uppercase text-everwise-muted">Backtest WAPE</p>
                <p className="mt-1 font-display text-xl font-bold tabular-nums">
                  {typeof metrics.wape === 'number'
                    ? `${(metrics.wape * 100).toFixed(1)}%`
                    : 'N/A'}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] uppercase text-everwise-muted">MAE</p>
                <p className="mt-1 font-display text-xl font-bold tabular-nums">
                  {typeof metrics.mae === 'string' ? metrics.mae : 'N/A'}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] uppercase text-everwise-muted">Historical Periods</p>
                <p className="mt-1 font-display text-xl font-bold tabular-nums">
                  {typeof metrics.samplePoints === 'number' ? metrics.samplePoints : 0}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-[11px] uppercase text-everwise-muted">Horizon</p>
                <p className="mt-1 font-display text-xl font-bold tabular-nums">
                  {latest.horizonDays} days
                </p>
              </CardContent>
            </Card>
          </div>
        )}

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="text-sm">
              {kind === 'SALES' ? '30-Day Sales Forecast' : '30-Day Cash Flow Forecast'}
            </CardTitle>
            {latest && (
              <Badge variant="neutral">
                {latest.modelVersion.algorithm} v{latest.modelVersion.version}
              </Badge>
            )}
          </CardHeader>
          <CardContent>
            {chartData.length === 0 ? (
              <p className="py-12 text-center text-sm text-everwise-muted">
                No forecast points generated yet. Click Generate after recording historical entries and starting the Python AI service.
              </p>
            ) : (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Area type="monotone" dataKey="Upper" stroke="#94A3B8" fill="#CBD5E1" fillOpacity={0.25} />
                    <Area type="monotone" dataKey="Predicted" stroke="#2EC4B6" fill="#2EC4B6" fillOpacity={0.2} />
                    <Area type="monotone" dataKey="Lower" stroke="#94A3B8" fill="#FFFFFF" fillOpacity={0.6} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
            {latest && (
              <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-everwise-muted dark:bg-navy-dark">
                {latest.assumptionsText}
              </p>
            )}
          </CardContent>
        </Card>

        {canManageAnomalies && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Package className="h-4 w-4 text-everwise-teal" />
                Product Demand &amp; Replenishment (30-Day Cover Target)
              </CardTitle>
              {replenishment && (
                <div className="flex gap-1.5 text-[11px]">
                  <Badge variant={replenishment.reorderNowCount > 0 ? 'warning' : 'success'}>
                    {replenishment.reorderNowCount} Reorder Now
                  </Badge>
                  <Badge variant="neutral">{replenishment.watchCount} Watch</Badge>
                </div>
              )}
            </CardHeader>
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-everwise-muted dark:bg-navy-dark">
                  <tr>
                    <th className="px-4 py-2.5">Product</th>
                    <th className="px-4 py-2.5 text-right">On Hand</th>
                    <th className="px-4 py-2.5 text-right">Velocity / Day</th>
                    <th className="px-4 py-2.5 text-right">Days Cover</th>
                    <th className="px-4 py-2.5 text-right">Suggested Reorder</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-everwise-border dark:divide-[#233856]">
                  {!replenishment || replenishment.items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-6 text-center text-xs text-everwise-muted">
                        Add inventory products and sales to compute replenishment demand.
                      </td>
                    </tr>
                  ) : (
                    replenishment.items.map((item) => (
                      <tr key={item.productId}>
                        <td className="px-4 py-2.5">
                          <span className="font-medium">{item.name}</span>
                          <span className="ml-1.5 font-mono text-[11px] text-everwise-muted">
                            {item.sku}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                          {item.quantityOnHand} {item.unit}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                          {Number(item.dailyVelocity).toFixed(2)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                          {item.daysOfCover ?? '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                          {Number(item.suggestedReorderQty) > 0
                            ? `${item.suggestedReorderQty} ${item.unit}`
                            : '0'}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge
                            variant={
                              item.urgency === 'REORDER_NOW'
                                ? 'warning'
                                : item.urgency === 'WATCH'
                                  ? 'neutral'
                                  : 'success'
                            }
                          >
                            {item.urgency === 'REORDER_NOW'
                              ? 'Reorder Now'
                              : item.urgency === 'WATCH'
                                ? 'Watch'
                                : 'Healthy'}
                          </Badge>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}

        {canManageAnomalies && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="flex items-center gap-2 text-sm">
                <ShieldAlert className="h-4 w-4 text-everwise-teal" />
                Expense Anomaly Detection (MAD Robust Z-Score)
              </CardTitle>
              <Button
                size="sm"
                variant="outline"
                onClick={() => scanAnomaliesMutation.mutate()}
                disabled={scanAnomaliesMutation.isPending}
              >
                <AlertTriangle className="mr-1.5 h-3.5 w-3.5" />
                {scanAnomaliesMutation.isPending ? 'Scanning...' : 'Scan Expenses'}
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {anomalies.length === 0 ? (
                <p className="py-6 text-center text-xs text-everwise-muted">
                  No expense anomalies detected yet. Click &ldquo;Scan Expenses&rdquo; to evaluate posted expenses for unusual spikes.
                </p>
              ) : (
                anomalies.map((alert) => (
                  <div
                    key={alert.id}
                    className="rounded-xl border border-everwise-border p-3 text-xs dark:border-[#233856]"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            alert.status === 'OPEN'
                              ? 'warning'
                              : alert.status === 'RESOLVED'
                                ? 'success'
                                : 'neutral'
                          }
                        >
                          {alert.status}
                        </Badge>
                        <span className="font-semibold tabular-nums">
                          ETB {alert.actualValue}
                        </span>
                        <span className="text-everwise-muted">
                          Score: {alert.anomalyScore}
                        </span>
                      </div>
                      <span className="text-[11px] text-everwise-muted">
                        Expected median: {alert.expectedRangeJson?.median ?? 'N/A'}
                      </span>
                    </div>
                    <p className="mt-1.5 text-everwise-muted">{alert.explanation}</p>
                    {alert.status === 'OPEN' && (
                      <div className="mt-2.5 flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            updateAnomalyMutation.mutate({ id: alert.id, status: 'ACKNOWLEDGED' })
                          }
                        >
                          Acknowledge
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            updateAnomalyMutation.mutate({ id: alert.id, status: 'RESOLVED' })
                          }
                        >
                          Resolve
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            updateAnomalyMutation.mutate({ id: alert.id, status: 'FALSE_POSITIVE' })
                          }
                        >
                          False Positive
                        </Button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
