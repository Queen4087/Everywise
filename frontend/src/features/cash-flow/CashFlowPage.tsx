import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, CheckCircle2, Landmark, Smartphone, Wallet } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { formatCurrency } from '@/lib/format';
import { extractApiErrorMessage } from '@/services/apiClient';
import { listBranches } from '@/services/business.service';
import {
  completeReconciliation,
  createReconciliation,
  createTransfer,
  getCashFlowSummary,
  listFinancialAccounts,
  listReconciliations,
} from '@/services/finance.service';

export function CashFlowPage() {
  const { activeBusinessId, activeBranchId, activeMembership, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = activeMembership?.business.baseCurrency ?? 'ETB';
  const canPost = hasPermission('transactions:post');
  const canReconcile = hasPermission('cash:reconcile');
  const branchParam = activeBranchId !== 'ALL' ? activeBranchId : undefined;

  const [feedback, setFeedback] = React.useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [fromId, setFromId] = React.useState('');
  const [toId, setToId] = React.useState('');
  const [transferAmount, setTransferAmount] = React.useState('');
  const [transferDesc, setTransferDesc] = React.useState('');
  const [transferBranchId, setTransferBranchId] = React.useState('');

  const [reconAccountId, setReconAccountId] = React.useState('');
  const [reconDate, setReconDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [reconBalance, setReconBalance] = React.useState('');

  const { data: branches = [] } = useQuery({
    queryKey: ['branches', activeBusinessId],
    queryFn: listBranches,
    enabled: Boolean(activeBusinessId),
  });
  const { data: accounts = [] } = useQuery({
    queryKey: ['financial-accounts', activeBusinessId],
    queryFn: listFinancialAccounts,
    enabled: Boolean(activeBusinessId),
  });
  const { data: summary } = useQuery({
    queryKey: ['cash-flow-summary', activeBusinessId, branchParam],
    queryFn: () => getCashFlowSummary({ branchId: branchParam }),
    enabled: Boolean(activeBusinessId),
  });
  const { data: reconciliations = [] } = useQuery({
    queryKey: ['reconciliations', activeBusinessId],
    queryFn: listReconciliations,
    enabled: Boolean(activeBusinessId) && canReconcile,
  });

  React.useEffect(() => {
    if (!transferBranchId && branches.length > 0) {
      setTransferBranchId((branches.find((b) => b.isHeadquarters) ?? branches[0]).id);
    }
    if (!fromId && accounts.length > 0) setFromId(accounts[0].id);
    if (!toId && accounts.length > 1) setToId(accounts[1].id);
    if (!reconAccountId && accounts.length > 0) setReconAccountId(accounts[0].id);
  }, [accounts, branches, fromId, reconAccountId, toId, transferBranchId]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['financial-accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['cash-flow-summary'] });
    void queryClient.invalidateQueries({ queryKey: ['reconciliations'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
  };

  const transferMutation = useMutation({
    mutationFn: () =>
      createTransfer({
        branchId: transferBranchId,
        fromFinancialAccountId: fromId,
        toFinancialAccountId: toId,
        txDate: new Date().toISOString().slice(0, 10),
        amount: transferAmount.trim(),
        description: transferDesc.trim() || 'Internal account transfer',
      }),
    onSuccess: () => {
      setFeedback({ kind: 'ok', text: 'Internal transfer posted without affecting Revenue or Expenses.' });
      setTransferAmount('');
      setTransferDesc('');
      invalidate();
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const reconMutation = useMutation({
    mutationFn: () =>
      createReconciliation({
        financialAccountId: reconAccountId,
        statementDate: reconDate,
        statementClosingBalance: reconBalance.trim(),
      }),
    onSuccess: (r) => {
      setFeedback({
        kind: 'ok',
        text: `Reconciliation created. Difference vs sub-ledger: ${formatCurrency(r.difference, currency)}.`,
      });
      setReconBalance('');
      invalidate();
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const completeReconMutation = useMutation({
    mutationFn: (id: string) => completeReconciliation(id),
    onSuccess: () => {
      setFeedback({ kind: 'ok', text: 'Reconciliation marked complete.' });
      invalidate();
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const accountIcon = (type: string) => {
    if (type === 'BANK') return <Landmark className="h-4 w-4 text-everwise-teal" />;
    if (type === 'MOBILE_MONEY') return <Smartphone className="h-4 w-4 text-everwise-teal" />;
    return <Wallet className="h-4 w-4 text-everwise-teal" />;
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Cash Flow &amp; Accounts</h1>
          <p className="mt-1 text-sm text-everwise-muted">
            Monitor Cash, Commercial Bank, Telebirr, and CBE Birr balances tied to the posted General Ledger.
          </p>
        </div>

        {feedback && (
          <div
            className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-sm ${
              feedback.kind === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            <span>{feedback.text}</span>
            <button type="button" className="text-xs underline" onClick={() => setFeedback(null)}>
              Dismiss
            </button>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-4">
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-everwise-muted">Total Liquid Cash (GL)</p>
              <p className="mt-1 font-display text-xl font-bold tabular-nums">
                {formatCurrency(summary?.totalLiquidCash ?? '0', currency)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-everwise-muted">Cash on Hand (1010)</p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums">
                {formatCurrency(summary?.cashBalance ?? '0', currency)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-everwise-muted">Bank Accounts (1020)</p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums">
                {formatCurrency(summary?.bankBalance ?? '0', currency)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-everwise-muted">Mobile Money (1030)</p>
              <p className="mt-1 font-display text-lg font-bold tabular-nums">
                {formatCurrency(summary?.mobileMoneyBalance ?? '0', currency)}
              </p>
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {accounts.map((acct) => (
            <Card key={acct.id}>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm">{acct.name}</CardTitle>
                {accountIcon(acct.accountType)}
              </CardHeader>
              <CardContent>
                <p className="font-display text-lg font-bold tabular-nums">
                  {formatCurrency(acct.currentBalance, acct.currency)}
                </p>
                <p className="mt-0.5 text-xs text-everwise-muted">
                  {acct.providerName || acct.accountType} • GL {acct.glAccount.code}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {canPost && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ArrowLeftRight className="h-4 w-4 text-everwise-teal" />
                  Quick Internal Transfer
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <select
                    value={fromId}
                    onChange={(e) => setFromId(e.target.value)}
                    className="h-9 rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        From: {a.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={toId}
                    onChange={(e) => setToId(e.target.value)}
                    className="h-9 rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        To: {a.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={transferAmount}
                    onChange={(e) => setTransferAmount(e.target.value)}
                    placeholder={`Amount (${currency})`}
                    className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark"
                  />
                  <input
                    type="text"
                    value={transferDesc}
                    onChange={(e) => setTransferDesc(e.target.value)}
                    placeholder="e.g., Telebirr to CBE settlement"
                    className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  />
                </div>
                <Button
                  disabled={
                    !fromId ||
                    !toId ||
                    fromId === toId ||
                    !transferAmount.trim() ||
                    transferMutation.isPending
                  }
                  onClick={() => transferMutation.mutate()}
                >
                  Post Transfer
                </Button>
              </CardContent>
            </Card>
          )}

          {canReconcile && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CheckCircle2 className="h-4 w-4 text-everwise-teal" />
                  Account Reconciliation
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-3">
                  <select
                    value={reconAccountId}
                    onChange={(e) => setReconAccountId(e.target.value)}
                    className="h-9 rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    value={reconDate}
                    onChange={(e) => setReconDate(e.target.value)}
                    className="h-9 rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    value={reconBalance}
                    onChange={(e) => setReconBalance(e.target.value)}
                    placeholder="Statement bal."
                    className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark"
                  />
                </div>
                <Button
                  size="sm"
                  disabled={!reconAccountId || !reconBalance.trim() || reconMutation.isPending}
                  onClick={() => reconMutation.mutate()}
                >
                  Start Reconciliation
                </Button>

                {reconciliations.length > 0 && (
                  <div className="divide-y divide-everwise-border rounded-lg border border-everwise-border text-xs dark:divide-[#233856] dark:border-[#233856]">
                    {reconciliations.slice(0, 5).map((r) => (
                      <div key={r.id} className="flex items-center justify-between gap-2 p-2.5">
                        <div>
                          <p className="font-semibold">
                            {r.financialAccount.name} • {r.statementDate}
                          </p>
                          <p className="text-everwise-muted">
                            Diff: {formatCurrency(r.difference, currency)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge variant={r.status === 'COMPLETED' ? 'success' : 'warning'}>
                            {r.status}
                          </Badge>
                          {r.status === 'IN_PROGRESS' && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => completeReconMutation.mutate(r.id)}
                            >
                              Complete
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </AppShell>
  );
}
