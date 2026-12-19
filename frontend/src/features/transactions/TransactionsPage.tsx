import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, Plus, RotateCcw } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { formatCurrency } from '@/lib/format';
import { extractApiErrorMessage } from '@/services/apiClient';
import { listBranches } from '@/services/business.service';
import {
  approveTransaction,
  bootstrapFinanceDefaults,
  createTransaction,
  listFinancialAccounts,
  listPaymentMethods,
  listTransactionCategories,
  listTransactions,
  postTransaction,
  reverseTransaction,
} from '@/services/finance.service';
import type {
  FinancialTransactionItem,
  FinancialTransactionType,
  TransactionApprovalStatus,
} from '@/types/finance.types';

const TX_TYPE_LABELS: Record<FinancialTransactionType, string> = {
  INCOME: 'Income',
  EXPENSE: 'Expense',
  CAPITAL_CONTRIBUTION: 'Owner Capital',
  OWNER_WITHDRAWAL: 'Owner Withdrawal',
  LOAN_RECEIVED: 'Loan Received',
  LOAN_REPAYMENT: 'Loan Repayment',
  TRANSFER: 'Internal Transfer',
  ASSET_PURCHASE: 'Asset Purchase',
  LIABILITY_SETTLEMENT: 'Liability Settlement',
};

function txStatusBadge(status: TransactionApprovalStatus) {
  if (status === 'POSTED') return <Badge variant="success">POSTED</Badge>;
  if (status === 'REVERSED' || status === 'PENDING_REVIEW') return <Badge variant="warning">{status}</Badge>;
  if (status === 'REJECTED') return <Badge variant="error">REJECTED</Badge>;
  return <Badge variant="neutral">{status}</Badge>;
}

export function TransactionsPage() {
  const { activeBusinessId, activeBranchId, activeMembership, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = activeMembership?.business.baseCurrency ?? 'ETB';
  const canPost = hasPermission('transactions:post');
  const canApprove = hasPermission('transactions:approve');
  const canReverse = hasPermission('transactions:reverse');
  const canBootstrap = hasPermission('cash:accounts:manage');

  const branchParam = activeBranchId !== 'ALL' ? activeBranchId : undefined;
  const [typeFilter, setTypeFilter] = React.useState<FinancialTransactionType | ''>('');
  const [search, setSearch] = React.useState('');
  const [showForm, setShowForm] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [reverseTarget, setReverseTarget] = React.useState<FinancialTransactionItem | null>(null);
  const [reverseReason, setReverseReason] = React.useState('');

  // Form state
  const [txType, setTxType] = React.useState<FinancialTransactionType>('EXPENSE');
  const [txDate, setTxDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [branchId, setBranchId] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [taxAmount, setTaxAmount] = React.useState('0');
  const [interestAmount, setInterestAmount] = React.useState('0');
  const [description, setDescription] = React.useState('');
  const [counterpartyName, setCounterpartyName] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('');
  const [financialAccountId, setFinancialAccountId] = React.useState('');
  const [targetFinancialAccountId, setTargetFinancialAccountId] = React.useState('');
  const [paymentMethodId, setPaymentMethodId] = React.useState('');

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
  const { data: categories = [] } = useQuery({
    queryKey: ['tx-categories', activeBusinessId],
    queryFn: listTransactionCategories,
    enabled: Boolean(activeBusinessId),
  });
  const { data: paymentMethods = [] } = useQuery({
    queryKey: ['payment-methods', activeBusinessId],
    queryFn: listPaymentMethods,
    enabled: Boolean(activeBusinessId),
  });
  const { data: txRes, isLoading } = useQuery({
    queryKey: ['transactions', activeBusinessId, branchParam, typeFilter, search],
    queryFn: () =>
      listTransactions({
        branchId: branchParam,
        txType: typeFilter || undefined,
        search: search.trim() || undefined,
        limit: 50,
      }),
    enabled: Boolean(activeBusinessId),
  });

  React.useEffect(() => {
    if (!branchId && branches.length > 0) {
      const preferred =
        branches.find((b) => b.id === activeBranchId) ??
        branches.find((b) => b.isHeadquarters) ??
        branches[0];
      if (preferred) setBranchId(preferred.id);
    }
    if (!financialAccountId && accounts.length > 0) {
      setFinancialAccountId(accounts[0].id);
    }
  }, [accounts, activeBranchId, branchId, branches, financialAccountId]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['transactions'] });
    void queryClient.invalidateQueries({ queryKey: ['financial-accounts'] });
    void queryClient.invalidateQueries({ queryKey: ['cash-flow-summary'] });
    void queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    void queryClient.invalidateQueries({ queryKey: ['journal-entries'] });
    void queryClient.invalidateQueries({ queryKey: ['trial-balance'] });
  };

  const bootstrapMutation = useMutation({
    mutationFn: bootstrapFinanceDefaults,
    onSuccess: () => {
      setFeedback({ kind: 'ok', text: 'Default Cash, Bank, Telebirr, CBE Birr accounts and categories initialized.' });
      void queryClient.invalidateQueries({ queryKey: ['financial-accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['tx-categories'] });
      void queryClient.invalidateQueries({ queryKey: ['payment-methods'] });
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const createMutation = useMutation({
    mutationFn: (postNow: boolean) =>
      createTransaction({
        branchId,
        txType,
        txDate,
        amount: amount.trim(),
        taxAmount: taxAmount.trim() || '0',
        interestAmount: txType === 'LOAN_REPAYMENT' ? interestAmount.trim() || '0' : '0',
        description: description.trim(),
        counterpartyName: counterpartyName.trim() || undefined,
        categoryId: categoryId || undefined,
        paymentMethodId: paymentMethodId || undefined,
        financialAccountId,
        targetFinancialAccountId: txType === 'TRANSFER' ? targetFinancialAccountId : undefined,
        postImmediately: postNow,
      }),
    onSuccess: (created) => {
      setFeedback({
        kind: 'ok',
        text: `${created.referenceNo} saved (${created.approvalStatus})${
          created.journalEntry ? ` → GL ${created.journalEntry.entryNumber}` : ''
        }.`,
      });
      setAmount('');
      setTaxAmount('0');
      setInterestAmount('0');
      setDescription('');
      setCounterpartyName('');
      setShowForm(false);
      invalidate();
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const postMutation = useMutation({
    mutationFn: (id: string) => postTransaction(id),
    onSuccess: (p) => {
      setFeedback({ kind: 'ok', text: `Posted ${p.referenceNo} to the general ledger.` });
      invalidate();
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const approveMutation = useMutation({
    mutationFn: (id: string) => approveTransaction(id),
    onSuccess: (a) => {
      setFeedback({ kind: 'ok', text: `Approved ${a.referenceNo}.` });
      invalidate();
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const reverseMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => reverseTransaction(id, reason),
    onSuccess: (res) => {
      setFeedback({
        kind: 'ok',
        text: `Reversed ${res.transaction.referenceNo} via ${res.reversalEntryNumber}.`,
      });
      setReverseTarget(null);
      setReverseReason('');
      invalidate();
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const canSubmit =
    Boolean(branchId) &&
    Boolean(financialAccountId) &&
    description.trim().length >= 3 &&
    /^\d+(\.\d{1,4})?$/.test(amount.trim()) &&
    (txType !== 'TRANSFER' || (Boolean(targetFinancialAccountId) && targetFinancialAccountId !== financialAccountId));

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold">Financial Transactions</h1>
            <p className="mt-1 text-sm text-everwise-muted">
              Record all 9 SME transaction types with automatic double-entry GL posting (loans, capital, drawings & transfers stay separate from profit).
            </p>
          </div>
          <div className="flex gap-2">
            {canBootstrap && accounts.length === 0 && (
              <Button variant="outline" onClick={() => bootstrapMutation.mutate()}>
                Initialize Defaults
              </Button>
            )}
            <Button onClick={() => setShowForm((prev) => !prev)}>
              <Plus className="mr-1.5 h-4 w-4" />
              {showForm ? 'Close Form' : 'New Transaction'}
            </Button>
          </div>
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

        {showForm && (
          <Card className="border-everwise-teal/40">
            <CardHeader>
              <CardTitle className="text-base">Record Financial Transaction</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-everwise-muted">Type</label>
                  <select
                    value={txType}
                    onChange={(e) => setTxType(e.target.value as FinancialTransactionType)}
                    className="h-9 w-full rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  >
                    {(Object.keys(TX_TYPE_LABELS) as FinancialTransactionType[]).map((t) => (
                      <option key={t} value={t}>
                        {TX_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-everwise-muted">Date</label>
                  <input
                    type="date"
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="h-9 w-full rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-everwise-muted">Branch</label>
                  <select
                    value={branchId}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-everwise-muted">
                    Amount ({currency})
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                    className="h-9 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark"
                  />
                </div>
                {(txType === 'INCOME' || txType === 'EXPENSE' || txType === 'ASSET_PURCHASE') && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-everwise-muted">
                      Tax / VAT Included ({currency})
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={taxAmount}
                      onChange={(e) => setTaxAmount(e.target.value)}
                      className="h-9 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark"
                    />
                  </div>
                )}
                {txType === 'LOAN_REPAYMENT' && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-everwise-muted">
                      Interest Portion ({currency})
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={interestAmount}
                      onChange={(e) => setInterestAmount(e.target.value)}
                      className="h-9 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark"
                    />
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs font-medium text-everwise-muted">
                    {txType === 'TRANSFER' ? 'From Account' : 'Account'}
                  </label>
                  <select
                    value={financialAccountId}
                    onChange={(e) => setFinancialAccountId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.accountType})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                {txType === 'TRANSFER' ? (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-everwise-muted">
                      To Account
                    </label>
                    <select
                      value={targetFinancialAccountId}
                      onChange={(e) => setTargetFinancialAccountId(e.target.value)}
                      className="h-9 w-full rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                    >
                      <option value="">Select destination...</option>
                      {accounts
                        .filter((a) => a.id !== financialAccountId)
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({a.accountType})
                          </option>
                        ))}
                    </select>
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-everwise-muted">
                      Category
                    </label>
                    <select
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="h-9 w-full rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                    >
                      <option value="">Default GL Mapping</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.defaultAccount.code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <div>
                  <label className="mb-1 block text-xs font-medium text-everwise-muted">
                    Payment Method
                  </label>
                  <select
                    value={paymentMethodId}
                    onChange={(e) => setPaymentMethodId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  >
                    <option value="">Optional</option>
                    {paymentMethods.map((pm) => (
                      <option key={pm.id} value={pm.id}>
                        {pm.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-everwise-muted">
                    Counterparty (optional)
                  </label>
                  <input
                    type="text"
                    value={counterpartyName}
                    onChange={(e) => setCounterpartyName(e.target.value)}
                    placeholder="Customer / vendor / bank"
                    className="h-9 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-everwise-muted">
                  Description
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe this financial transaction..."
                  className="h-9 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  variant="outline"
                  disabled={!canSubmit || createMutation.isPending}
                  onClick={() => createMutation.mutate(false)}
                >
                  Save Draft
                </Button>
                {canPost && (
                  <Button
                    disabled={!canSubmit || createMutation.isPending}
                    onClick={() => createMutation.mutate(true)}
                  >
                    Post to Ledger
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {reverseTarget && (
          <Card className="border-amber-300">
            <CardContent className="flex flex-wrap items-center gap-3 pt-4">
              <span className="text-xs font-semibold">Reverse {reverseTarget.referenceNo}:</span>
              <input
                type="text"
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                placeholder="Reason (min 5 chars)..."
                className="h-9 flex-1 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
              />
              <Button size="sm" variant="outline" onClick={() => setReverseTarget(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={reverseReason.trim().length < 5 || reverseMutation.isPending}
                onClick={() =>
                  reverseMutation.mutate({ id: reverseTarget.id, reason: reverseReason.trim() })
                }
              >
                Confirm
              </Button>
            </CardContent>
          </Card>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reference or description..."
            className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
          />
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as FinancialTransactionType | '')}
            className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
          >
            <option value="">All 9 Types</option>
            {(Object.keys(TX_TYPE_LABELS) as FinancialTransactionType[]).map((t) => (
              <option key={t} value={t}>
                {TX_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>

        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-everwise-muted dark:bg-navy-dark">
                <tr>
                  <th className="px-4 py-3">Date / Ref</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Description & Account</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-everwise-border dark:divide-[#233856]">
                {isLoading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-everwise-muted">
                      Loading transactions...
                    </td>
                  </tr>
                ) : !txRes?.data.length ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-everwise-muted">
                      No transactions yet. Record your first transaction above.
                    </td>
                  </tr>
                ) : (
                  txRes.data.map((tx) => (
                    <tr key={tx.id}>
                      <td className="px-4 py-2.5">
                        <p className="font-mono text-xs font-semibold">{tx.referenceNo}</p>
                        <p className="text-xs text-everwise-muted">{tx.txDate}</p>
                      </td>
                      <td className="px-4 py-2.5 text-xs font-medium">
                        {TX_TYPE_LABELS[tx.txType]}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="font-medium">{tx.description}</p>
                        <p className="text-xs text-everwise-muted">
                          {tx.financialAccount.name}
                          {tx.targetFinancialAccount ? ` → ${tx.targetFinancialAccount.name}` : ''}
                          {tx.journalEntry ? ` • GL ${tx.journalEntry.entryNumber}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-2.5">{txStatusBadge(tx.approvalStatus)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                        {formatCurrency(tx.amount, currency)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex justify-end gap-1.5">
                          {tx.approvalStatus === 'PENDING_REVIEW' && canApprove && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => approveMutation.mutate(tx.id)}
                            >
                              <Check className="mr-1 h-3 w-3" />
                              Approve
                            </Button>
                          )}
                          {(tx.approvalStatus === 'DRAFT' || tx.approvalStatus === 'APPROVED') &&
                            canPost && (
                              <Button size="sm" onClick={() => postMutation.mutate(tx.id)}>
                                Post
                              </Button>
                            )}
                          {tx.approvalStatus === 'POSTED' && canReverse && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setReverseTarget(tx);
                                setReverseReason('');
                              }}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
