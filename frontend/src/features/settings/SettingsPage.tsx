import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Landmark, ShieldAlert, Settings as SettingsIcon } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { listSessions, revokeSession } from '@/services/auth.service';
import { extractApiErrorMessage } from '@/services/apiClient';
import {
  createTaxConfig,
  getBusinessDetails,
  listAuditLogs,
  listTaxConfigs,
  updateBusinessDetails,
} from '@/services/business.service';

export function SettingsPage() {
  const { activeBusinessId, hasPermission, refreshProfile, logoutAll } = useAuth();
  const queryClient = useQueryClient();

  const canManageBiz = hasPermission('business:manage');
  const canManageTax = hasPermission('tax:manage');
  const canReadAudit = hasPermission('audit:read');

  const { data: business } = useQuery({
    queryKey: ['business-detail', activeBusinessId],
    queryFn: () => getBusinessDetails(activeBusinessId!),
    enabled: Boolean(activeBusinessId),
  });

  const { data: taxConfigs = [] } = useQuery({
    queryKey: ['tax-configs', activeBusinessId],
    queryFn: () => listTaxConfigs(activeBusinessId!),
    enabled: Boolean(activeBusinessId) && hasPermission('tax:read'),
  });

  const { data: sessions = [] } = useQuery({
    queryKey: ['sessions'],
    queryFn: listSessions,
  });

  const { data: auditData } = useQuery({
    queryKey: ['audit-logs', activeBusinessId],
    queryFn: () => listAuditLogs(activeBusinessId!, 1, 15),
    enabled: Boolean(activeBusinessId) && canReadAudit,
  });

  const [bizName, setBizName] = React.useState('');
  const [tinNumber, setTinNumber] = React.useState('');
  const [taxName, setTaxName] = React.useState('');
  const [taxType, setTaxType] = React.useState<'VAT' | 'WITHHOLDING' | 'TOT' | 'CUSTOM'>('VAT');
  const [taxRate, setTaxRate] = React.useState('15.0000');
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (business) {
      setBizName(business.name);
      setTinNumber(business.tinNumber ?? '');
    }
  }, [business]);

  const updateBizMut = useMutation({
    mutationFn: () =>
      updateBusinessDetails(activeBusinessId!, {
        name: bizName.trim(),
        tinNumber: tinNumber.trim(),
      }),
    onSuccess: () => {
      setNotice('Business settings saved.');
      setError(null);
      void refreshProfile();
      void queryClient.invalidateQueries({ queryKey: ['business-detail', activeBusinessId] });
    },
    onError: (err) => setError(extractApiErrorMessage(err)),
  });

  const createTaxMut = useMutation({
    mutationFn: () =>
      createTaxConfig(activeBusinessId!, {
        name: taxName.trim(),
        taxType,
        ratePercent: taxRate.trim(),
        effectiveFrom: new Date().toISOString(),
      }),
    onSuccess: () => {
      setTaxName('');
      setNotice('Tax rule added.');
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ['tax-configs', activeBusinessId] });
    },
    onError: (err) => setError(extractApiErrorMessage(err)),
  });

  const revokeSessionMut = useMutation({
    mutationFn: revokeSession,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Business & Security Settings</h1>
          <p className="text-sm text-everwise-muted">
            Configure business profile, tax rates, active sessions, and audit history.
          </p>
        </div>

        {notice && (
          <div className="rounded-lg bg-everwise-mint p-3 text-sm text-[#0B6B58]">{notice}</div>
        )}
        {error && (
          <div className="rounded-lg bg-red-50 p-3 text-sm text-everwise-error">{error}</div>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <SettingsIcon className="h-4 w-4 text-everwise-teal" />
                Business Profile
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-everwise-muted">Business Name</label>
                <input
                  value={bizName}
                  onChange={(e) => setBizName(e.target.value)}
                  disabled={!canManageBiz}
                  className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm disabled:bg-slate-50"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-everwise-muted">TIN Number</label>
                <input
                  value={tinNumber}
                  onChange={(e) => setTinNumber(e.target.value)}
                  disabled={!canManageBiz}
                  className="h-10 w-full rounded-lg border border-everwise-border px-3 text-sm disabled:bg-slate-50"
                />
              </div>
              {canManageBiz && (
                <Button onClick={() => updateBizMut.mutate()} disabled={updateBizMut.isPending}>
                  {updateBizMut.isPending ? 'Saving...' : 'Save Profile'}
                </Button>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <Landmark className="h-4 w-4 text-everwise-teal" />
                Tax Configurations
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {taxConfigs.length === 0 ? (
                <p className="text-xs text-everwise-muted">No tax configurations set.</p>
              ) : (
                <div className="divide-y divide-everwise-border">
                  {taxConfigs.map((t) => (
                    <div key={t.id} className="flex items-center justify-between py-2 text-sm">
                      <div>
                        <p className="font-medium">{t.name}</p>
                        <p className="text-xs text-everwise-muted">
                          {t.taxType} • {t.ratePercent}%
                        </p>
                      </div>
                      <Badge variant={t.isActive ? 'success' : 'neutral'}>
                        {t.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}

              {canManageTax && (
                <div className="grid gap-2 pt-2 sm:grid-cols-3">
                  <input
                    placeholder="Rule name"
                    value={taxName}
                    onChange={(e) => setTaxName(e.target.value)}
                    className="h-9 rounded-lg border border-everwise-border px-2.5 text-xs"
                  />
                  <select
                    value={taxType}
                    onChange={(e) => setTaxType(e.target.value as typeof taxType)}
                    className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-xs"
                  >
                    <option value="VAT">VAT</option>
                    <option value="WITHHOLDING">Withholding</option>
                    <option value="TOT">TOT</option>
                    <option value="CUSTOM">Custom</option>
                  </select>
                  <div className="flex gap-2">
                    <input
                      value={taxRate}
                      onChange={(e) => setTaxRate(e.target.value)}
                      className="h-9 w-20 rounded-lg border border-everwise-border px-2 text-xs tabular-nums"
                    />
                    <Button size="sm" onClick={() => createTaxMut.mutate()}>
                      Add
                    </Button>
                  </div>
                </div>
              )}
              <p className="text-[11px] text-everwise-muted">
                Tax configurations are user-managed; verify rates with a qualified Ethiopian tax
                professional.
              </p>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="flex items-center gap-2 text-sm">
              <KeyRound className="h-4 w-4 text-everwise-teal" />
              Active Sessions ({sessions.length})
            </CardTitle>
            <Button size="sm" variant="outline" onClick={() => void logoutAll()}>
              Revoke All Sessions
            </Button>
          </CardHeader>
          <CardContent className="divide-y divide-everwise-border">
            {sessions.map((s) => (
              <div key={s.id} className="flex items-center justify-between py-2.5 text-xs">
                <div>
                  <p className="font-medium">{s.userAgent || 'Browser / API Session'}</p>
                  <p className="text-everwise-muted">
                    IP: {s.ipAddress || 'unknown'} • Created{' '}
                    {new Date(s.createdAt).toLocaleString()}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => revokeSessionMut.mutate(s.id)}
                >
                  Revoke
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>

        {canReadAudit && auditData && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <ShieldAlert className="h-4 w-4 text-everwise-teal" />
                Recent Audit Logs
              </CardTitle>
            </CardHeader>
            <CardContent className="divide-y divide-everwise-border">
              {auditData.data.map((log) => (
                <div key={log.id} className="flex items-center justify-between py-2 text-xs">
                  <div>
                    <p className="font-semibold">{log.action}</p>
                    <p className="text-everwise-muted">
                      {log.actorUser?.email ?? 'System'} • {log.entityType}
                    </p>
                  </div>
                  <span className="text-everwise-muted">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
