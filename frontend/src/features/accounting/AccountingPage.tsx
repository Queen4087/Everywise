import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  CalendarRange,
  CheckCircle2,
  FileSpreadsheet,
  Lock,
  Plus,
  Scale,
  ScrollText,
  Unlock,
  AlertTriangle,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { formatCurrency } from '@/lib/format';
import { extractApiErrorMessage } from '@/services/apiClient';
import {
  bootstrapAccounting,
  closeAccountingPeriod,
  createAccount,
  generateFiscalYearPeriods,
  getGeneralLedger,
  getStatementSummary,
  getTrialBalance,
  listAccountingPeriods,
  listAccounts,
  reopenAccountingPeriod,
} from '@/services/accounting.service';
import type { AccountType } from '@/types/accounting.types';
import { JournalEntriesTab } from './JournalEntriesTab';

type TabKey = 'coa' | 'journals' | 'ledger' | 'trial-balance' | 'periods';

const ACCOUNT_TYPES: AccountType[] = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'];

export function AccountingPage() {
  const { activeBusinessId, activeBranchId, activeMembership, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = activeMembership?.business.baseCurrency ?? 'ETB';

  const canManageCoa = hasPermission('accounting:coa:manage');
  const canManagePeriods = hasPermission('accounting:period:manage');
  const canAccessJournals = hasPermission('accounting:journal:create');

  const [activeTab, setActiveTab] = React.useState<TabKey>(canAccessJournals ? 'journals' : 'coa');
  const [coaTypeFilter, setCoaTypeFilter] = React.useState<AccountType | ''>('');
  const [showNewAccount, setShowNewAccount] = React.useState(false);
  const [newAcctCode, setNewAcctCode] = React.useState('');
  const [newAcctName, setNewAcctName] = React.useState('');
  const [newAcctType, setNewAcctType] = React.useState<AccountType>('EXPENSE');
  const [newAcctDesc, setNewAcctDesc] = React.useState('');

  const [ledgerAccountId, setLedgerAccountId] = React.useState('');
  const [startDate, setStartDate] = React.useState('');
  const [endDate, setEndDate] = React.useState('');
  const [reopenTargetId, setReopenTargetId] = React.useState<string | null>(null);
  const [reopenReason, setReopenReason] = React.useState('');
  const [generateYear, setGenerateYear] = React.useState(() => new Date().getUTCFullYear());
  const [banner, setBanner] = React.useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const branchParam = activeBranchId !== 'ALL' ? activeBranchId : undefined;

  const { data: accounts = [], isLoading: loadingAccounts } = useQuery({
    queryKey: ['accounting-accounts', activeBusinessId],
    queryFn: () => listAccounts({ includeInactive: true }),
    enabled: Boolean(activeBusinessId),
  });

  React.useEffect(() => {
    if (!ledgerAccountId && accounts.length > 0) {
      const cash = accounts.find((a) => a.code === '1010') ?? accounts[0];
      setLedgerAccountId(cash.id);
    }
  }, [accounts, ledgerAccountId]);

  const { data: periods = [] } = useQuery({
    queryKey: ['accounting-periods', activeBusinessId],
    queryFn: listAccountingPeriods,
    enabled: Boolean(activeBusinessId),
  });

  const { data: trialBalance } = useQuery({
    queryKey: ['trial-balance', activeBusinessId, branchParam, startDate, endDate],
    queryFn: () =>
      getTrialBalance({
        branchId: branchParam,
        startDate: startDate || undefined,
        asOfDate: endDate || undefined,
      }),
    enabled: Boolean(activeBusinessId) && activeTab === 'trial-balance',
  });

  const { data: statementSummary } = useQuery({
    queryKey: ['statement-summary', activeBusinessId, branchParam, startDate, endDate],
    queryFn: () =>
      getStatementSummary({
        branchId: branchParam,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      }),
    enabled: Boolean(activeBusinessId) && activeTab === 'trial-balance',
  });

  const { data: ledgerData } = useQuery({
    queryKey: ['general-ledger', activeBusinessId, ledgerAccountId, branchParam, startDate, endDate],
    queryFn: () =>
      getGeneralLedger({
        accountId: ledgerAccountId,
        branchId: branchParam,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      }),
    enabled: Boolean(activeBusinessId) && Boolean(ledgerAccountId) && activeTab === 'ledger',
  });

  const bootstrapMutation = useMutation({
    mutationFn: bootstrapAccounting,
    onSuccess: (res) => {
      setBanner({
        kind: 'ok',
        text: `Seeded ${res.accountsCreated} account(s) and ${res.periodsCreated} fiscal period(s).`,
      });
      void queryClient.invalidateQueries({ queryKey: ['accounting-accounts'] });
      void queryClient.invalidateQueries({ queryKey: ['accounting-periods'] });
    },
    onError: (err) => setBanner({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const createAccountMutation = useMutation({
    mutationFn: () =>
      createAccount({
        code: newAcctCode.trim().toUpperCase(),
        name: newAcctName.trim(),
        type: newAcctType,
        description: newAcctDesc.trim() || undefined,
      }),
    onSuccess: (acct) => {
      setBanner({ kind: 'ok', text: `Created account ${acct.code} — ${acct.name}.` });
      setNewAcctCode('');
      setNewAcctName('');
      setNewAcctDesc('');
      setShowNewAccount(false);
      void queryClient.invalidateQueries({ queryKey: ['accounting-accounts'] });
    },
    onError: (err) => setBanner({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const generatePeriodsMutation = useMutation({
    mutationFn: () => generateFiscalYearPeriods(generateYear),
    onSuccess: (res) => {
      setBanner({
        kind: 'ok',
        text: `Generated ${res.createdCount} new period(s) for fiscal year ${res.startYear}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['accounting-periods'] });
    },
    onError: (err) => setBanner({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const closePeriodMutation = useMutation({
    mutationFn: (id: string) => closeAccountingPeriod(id),
    onSuccess: (p) => {
      setBanner({ kind: 'ok', text: `Closed period "${p.name}". Posting is now locked.` });
      void queryClient.invalidateQueries({ queryKey: ['accounting-periods'] });
    },
    onError: (err) => setBanner({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const reopenPeriodMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      reopenAccountingPeriod(id, reason),
    onSuccess: (p) => {
      setBanner({ kind: 'ok', text: `Reopened period "${p.name}".` });
      setReopenTargetId(null);
      setReopenReason('');
      void queryClient.invalidateQueries({ queryKey: ['accounting-periods'] });
    },
    onError: (err) => setBanner({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const filteredAccounts = coaTypeFilter
    ? accounts.filter((a) => a.type === coaTypeFilter)
    : accounts;

  const tabs: Array<{ key: TabKey; label: string; icon: React.ElementType; show: boolean }> = [
    { key: 'journals', label: 'Journal Entries', icon: ScrollText, show: canAccessJournals },
    { key: 'coa', label: 'Chart of Accounts', icon: BookOpen, show: true },
    { key: 'ledger', label: 'General Ledger', icon: FileSpreadsheet, show: true },
    { key: 'trial-balance', label: 'Trial Balance & Statements', icon: Scale, show: true },
    { key: 'periods', label: 'Periods', icon: CalendarRange, show: true },
  ];

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold">Double-Entry Accounting</h1>
            <p className="mt-1 text-sm text-everwise-muted">
              Immutable ledger engine with fixed-precision DECIMAL(18,4) accounting and PostgreSQL balance enforcement.
            </p>
          </div>
          {canManageCoa && accounts.length === 0 && !loadingAccounts && (
            <Button
              onClick={() => bootstrapMutation.mutate()}
              disabled={bootstrapMutation.isPending}
            >
              Initialize Ethiopian SME CoA
            </Button>
          )}
        </div>

        {banner && (
          <div
            className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-sm ${
              banner.kind === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            <span>{banner.text}</span>
            <button type="button" className="text-xs underline" onClick={() => setBanner(null)}>
              Dismiss
            </button>
          </div>
        )}

        <div className="flex flex-wrap gap-2 border-b border-everwise-border pb-3 dark:border-[#233856]">
          {tabs
            .filter((t) => t.show)
            .map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                    active
                      ? 'bg-navy-deep text-everwise-teal'
                      : 'text-everwise-muted hover:bg-white hover:text-everwise-text dark:hover:bg-navy-dark'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {tab.label}
                </button>
              );
            })}
        </div>

        {activeTab === 'journals' && canAccessJournals && <JournalEntriesTab accounts={accounts} />}

        {activeTab === 'coa' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter account type"
                  value={coaTypeFilter}
                  onChange={(e) => setCoaTypeFilter(e.target.value as AccountType | '')}
                  className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
                >
                  <option value="">All Account Types ({accounts.length})</option>
                  {ACCOUNT_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              {canManageCoa && (
                <Button onClick={() => setShowNewAccount((prev) => !prev)}>
                  <Plus className="mr-1.5 h-4 w-4" />
                  Add Account
                </Button>
              )}
            </div>

            {showNewAccount && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">New Custom GL Account</CardTitle>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-4">
                  <input
                    type="text"
                    placeholder="Code (e.g., 6060)"
                    value={newAcctCode}
                    onChange={(e) => setNewAcctCode(e.target.value)}
                    className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  />
                  <input
                    type="text"
                    placeholder="Account name"
                    value={newAcctName}
                    onChange={(e) => setNewAcctName(e.target.value)}
                    className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  />
                  <select
                    value={newAcctType}
                    onChange={(e) => setNewAcctType(e.target.value as AccountType)}
                    className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  >
                    {ACCOUNT_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <Button
                    disabled={!newAcctCode.trim() || !newAcctName.trim() || createAccountMutation.isPending}
                    onClick={() => createAccountMutation.mutate()}
                  >
                    Save Account
                  </Button>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardContent className="overflow-x-auto p-0">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase text-everwise-muted dark:bg-navy-dark">
                    <tr>
                      <th className="px-4 py-3">Code</th>
                      <th className="px-4 py-3">Account Name</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Normal</th>
                      <th className="px-4 py-3">Flags</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-everwise-border dark:divide-[#233856]">
                    {filteredAccounts.map((acct) => (
                      <tr key={acct.id}>
                        <td className="px-4 py-2.5 font-mono text-xs font-semibold">{acct.code}</td>
                        <td className="px-4 py-2.5">
                          <p className="font-medium">{acct.name}</p>
                          {acct.description && (
                            <p className="text-xs text-everwise-muted">{acct.description}</p>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-xs">{acct.type}</td>
                        <td className="px-4 py-2.5 text-xs">{acct.normalBalance}</td>
                        <td className="px-4 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {acct.isSystem && <Badge variant="neutral">System</Badge>}
                            {acct.isControlAccount && <Badge variant="success">Control</Badge>}
                            {!acct.isActive && <Badge variant="error">Inactive</Badge>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        )}

        {activeTab === 'ledger' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-everwise-muted">Account</label>
                <select
                  aria-label="Select ledger account"
                  value={ledgerAccountId}
                  onChange={(e) => setLedgerAccountId(e.target.value)}
                  className="h-9 min-w-[240px] rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} — {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-everwise-muted">From</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="h-9 rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-everwise-muted">To</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="h-9 rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                />
              </div>
            </div>

            {ledgerData && (
              <>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Card>
                    <CardContent className="pt-4">
                      <p className="text-xs text-everwise-muted">Opening Balance</p>
                      <p className="mt-1 font-display text-lg font-bold tabular-nums">
                        {formatCurrency(ledgerData.openingBalance, currency)}
                      </p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="pt-4">
                      <p className="text-xs text-everwise-muted">Period Activity (Dr / Cr)</p>
                      <p className="mt-1 font-mono text-sm font-semibold tabular-nums">
                        {formatCurrency(ledgerData.totalDebits, currency)} /{' '}
                        {formatCurrency(ledgerData.totalCredits, currency)}
                      </p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="pt-4">
                      <p className="text-xs text-everwise-muted">Closing Balance</p>
                      <p className="mt-1 font-display text-lg font-bold tabular-nums">
                        {formatCurrency(ledgerData.closingBalance, currency)}
                      </p>
                    </CardContent>
                  </Card>
                </div>

                <Card>
                  <CardContent className="overflow-x-auto p-0">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-left text-xs uppercase text-everwise-muted dark:bg-navy-dark">
                        <tr>
                          <th className="px-4 py-3">Date</th>
                          <th className="px-4 py-3">Entry #</th>
                          <th className="px-4 py-3">Description</th>
                          <th className="px-4 py-3 text-right">Debit</th>
                          <th className="px-4 py-3 text-right">Credit</th>
                          <th className="px-4 py-3 text-right">Running Bal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-everwise-border dark:divide-[#233856]">
                        {ledgerData.data.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="px-4 py-6 text-center text-everwise-muted">
                              No posted ledger movements for this account and filter range.
                            </td>
                          </tr>
                        ) : (
                          ledgerData.data.map((row) => (
                            <tr key={row.lineId}>
                              <td className="px-4 py-2.5 text-xs">{row.entryDate}</td>
                              <td className="px-4 py-2.5 font-mono text-xs font-semibold">
                                {row.entryNumber}
                              </td>
                              <td className="px-4 py-2.5">{row.description}</td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                                {row.debitAmount !== '0.0000'
                                  ? formatCurrency(row.debitAmount, currency)
                                  : '—'}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                                {row.creditAmount !== '0.0000'
                                  ? formatCurrency(row.creditAmount, currency)
                                  : '—'}
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                                {formatCurrency(row.runningBalance, currency)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </CardContent>
                </Card>
              </>
            )}
          </div>
        )}

        {activeTab === 'trial-balance' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-everwise-muted">Start Date</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="h-9 rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-everwise-muted">As Of Date</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="h-9 rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  />
                </div>
              </div>
              {trialBalance && (
                <Badge variant={trialBalance.isBalanced ? 'success' : 'error'}>
                  {trialBalance.isBalanced ? (
                    <span className="flex items-center gap-1">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Trial Balance Reconciled (0.00)
                    </span>
                  ) : (
                    <span className="flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5" /> Out of Balance: {trialBalance.difference}
                    </span>
                  )}
                </Badge>
              )}
            </div>

            {statementSummary && (
              <div className="grid gap-4 md:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-sm">Income Statement Summary</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-1.5 text-sm tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-everwise-muted">Net Revenue</span>
                      <span className="font-semibold">
                        {formatCurrency(statementSummary.incomeStatement.netRevenue, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-everwise-muted">Cost of Goods Sold</span>
                      <span>{formatCurrency(statementSummary.incomeStatement.cogs, currency)}</span>
                    </div>
                    <div className="flex justify-between border-t border-everwise-border pt-1.5 dark:border-[#233856]">
                      <span className="font-medium">Gross Profit</span>
                      <span className="font-semibold">
                        {formatCurrency(statementSummary.incomeStatement.grossProfit, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-everwise-muted">Operating Expenses</span>
                      <span>
                        {formatCurrency(statementSummary.incomeStatement.operatingExpenses, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-everwise-border pt-1.5 font-bold dark:border-[#233856]">
                      <span>Net Profit</span>
                      <span>
                        {formatCurrency(statementSummary.incomeStatement.netProfit, currency)}
                      </span>
                    </div>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="flex flex-row items-center justify-between space-y-0">
                    <CardTitle className="text-sm">Accounting Equation Check</CardTitle>
                    <Badge variant={statementSummary.balanceSheet.isBalanced ? 'success' : 'error'}>
                      {statementSummary.balanceSheet.isBalanced ? 'Balanced' : 'Check Needed'}
                    </Badge>
                  </CardHeader>
                  <CardContent className="space-y-1.5 text-sm tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-everwise-muted">Total Assets</span>
                      <span className="font-semibold">
                        {formatCurrency(statementSummary.balanceSheet.totalAssets, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-everwise-muted">Total Liabilities</span>
                      <span>
                        {formatCurrency(statementSummary.balanceSheet.totalLiabilities, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-everwise-muted">Total Equity (incl. Net Profit)</span>
                      <span>
                        {formatCurrency(statementSummary.balanceSheet.totalEquity, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-everwise-border pt-1.5 font-bold dark:border-[#233856]">
                      <span>Liabilities + Equity</span>
                      <span>
                        {formatCurrency(
                          statementSummary.balanceSheet.totalLiabilitiesAndEquity,
                          currency,
                        )}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}

            <Card>
              <CardContent className="overflow-x-auto p-0">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase text-everwise-muted dark:bg-navy-dark">
                    <tr>
                      <th className="px-4 py-3">Code</th>
                      <th className="px-4 py-3">Account</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3 text-right">Debit Balance</th>
                      <th className="px-4 py-3 text-right">Credit Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-everwise-border dark:divide-[#233856]">
                    {!trialBalance?.accounts.length ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-everwise-muted">
                          No posted balances yet.
                        </td>
                      </tr>
                    ) : (
                      trialBalance.accounts.map((row) => (
                        <tr key={row.accountId}>
                          <td className="px-4 py-2.5 font-mono text-xs font-semibold">{row.code}</td>
                          <td className="px-4 py-2.5">{row.name}</td>
                          <td className="px-4 py-2.5 text-xs">{row.type}</td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                            {row.debitBalance !== '0.0000'
                              ? formatCurrency(row.debitBalance, currency)
                              : '—'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                            {row.creditBalance !== '0.0000'
                              ? formatCurrency(row.creditBalance, currency)
                              : '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {trialBalance && (
                    <tfoot className="bg-slate-50 font-bold dark:bg-navy-dark">
                      <tr>
                        <td colSpan={3} className="px-4 py-3 text-right">
                          Totals
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          {formatCurrency(trialBalance.totalDebits, currency)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          {formatCurrency(trialBalance.totalCredits, currency)}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </CardContent>
            </Card>
          </div>
        )}

        {activeTab === 'periods' && (
          <div className="space-y-4">
            {canManagePeriods && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={2000}
                  max={2100}
                  value={generateYear}
                  onChange={(e) => setGenerateYear(Number(e.target.value))}
                  className="h-9 w-28 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
                />
                <Button
                  size="sm"
                  disabled={generatePeriodsMutation.isPending}
                  onClick={() => generatePeriodsMutation.mutate()}
                >
                  Generate Fiscal Year (12 Months)
                </Button>
              </div>
            )}

            {reopenTargetId && (
              <Card className="border-amber-300">
                <CardContent className="flex flex-wrap items-center gap-3 pt-4">
                  <input
                    type="text"
                    value={reopenReason}
                    onChange={(e) => setReopenReason(e.target.value)}
                    placeholder="Reason for reopening period (min 5 chars)..."
                    className="h-9 flex-1 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  />
                  <Button size="sm" variant="outline" onClick={() => setReopenTargetId(null)}>
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={reopenReason.trim().length < 5 || reopenPeriodMutation.isPending}
                    onClick={() =>
                      reopenPeriodMutation.mutate({
                        id: reopenTargetId,
                        reason: reopenReason.trim(),
                      })
                    }
                  >
                    Confirm Reopen
                  </Button>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardContent className="overflow-x-auto p-0">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase text-everwise-muted dark:bg-navy-dark">
                    <tr>
                      <th className="px-4 py-3">Period</th>
                      <th className="px-4 py-3">Date Range</th>
                      <th className="px-4 py-3">Entries</th>
                      <th className="px-4 py-3">Status</th>
                      {canManagePeriods && <th className="px-4 py-3 text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-everwise-border dark:divide-[#233856]">
                    {periods.map((period) => (
                      <tr key={period.id}>
                        <td className="px-4 py-2.5 font-medium">{period.name}</td>
                        <td className="px-4 py-2.5 font-mono text-xs">
                          {period.startDate} to {period.endDate}
                        </td>
                        <td className="px-4 py-2.5 text-xs tabular-nums">{period.entryCount}</td>
                        <td className="px-4 py-2.5">
                          <Badge
                            variant={
                              period.status === 'OPEN'
                                ? 'success'
                                : period.status === 'CLOSED'
                                  ? 'warning'
                                  : 'error'
                            }
                          >
                            {period.status}
                          </Badge>
                        </td>
                        {canManagePeriods && (
                          <td className="px-4 py-2.5 text-right">
                            {period.status === 'OPEN' && (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={closePeriodMutation.isPending}
                                onClick={() => closePeriodMutation.mutate(period.id)}
                              >
                                <Lock className="mr-1 h-3.5 w-3.5" />
                                Close
                              </Button>
                            )}
                            {period.status === 'CLOSED' && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setReopenTargetId(period.id);
                                  setReopenReason('');
                                }}
                              >
                                <Unlock className="mr-1 h-3.5 w-3.5" />
                                Reopen
                              </Button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </AppShell>
  );
}
