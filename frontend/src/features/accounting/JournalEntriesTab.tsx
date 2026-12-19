import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Decimal from 'decimal.js';
import {
  CheckCircle2,
  Plus,
  RotateCcw,
  Trash2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { formatCurrency } from '@/lib/format';
import { extractApiErrorMessage } from '@/services/apiClient';
import {
  createJournalEntry,
  deleteDraftJournalEntry,
  listJournalEntries,
  postJournalEntry,
  reverseJournalEntry,
} from '@/services/accounting.service';
import { listBranches } from '@/services/business.service';
import type { AccountItem, JournalEntryItem, JournalEntryStatus } from '@/types/accounting.types';

interface DraftLine {
  key: string;
  accountId: string;
  debitAmount: string;
  creditAmount: string;
  description: string;
}

function makeLine(defaultAccountId = ''): DraftLine {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    accountId: defaultAccountId,
    debitAmount: '0',
    creditAmount: '0',
    description: '',
  };
}

function safeDecimal(value: string): Decimal {
  try {
    const trimmed = value.trim();
    if (!trimmed) return new Decimal(0);
    return new Decimal(trimmed);
  } catch {
    return new Decimal(0);
  }
}

function statusBadge(status: JournalEntryStatus) {
  if (status === 'POSTED') return <Badge variant="success">POSTED</Badge>;
  if (status === 'REVERSED') return <Badge variant="warning">REVERSED</Badge>;
  return <Badge variant="neutral">DRAFT</Badge>;
}

export function JournalEntriesTab({ accounts }: { accounts: AccountItem[] }) {
  const { activeBusinessId, activeBranchId, activeMembership, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = activeMembership?.business.baseCurrency ?? 'ETB';
  const canPost = hasPermission('accounting:journal:post');
  const canReverse = hasPermission('accounting:journal:reverse');

  const [statusFilter, setStatusFilter] = React.useState<JournalEntryStatus | ''>('');
  const [search, setSearch] = React.useState('');
  const [expandedId, setExpandedId] = React.useState<string | null>(null);
  const [showComposer, setShowComposer] = React.useState(false);
  const [reversalTarget, setReversalTarget] = React.useState<JournalEntryItem | null>(null);
  const [reversalReason, setReversalReason] = React.useState('');
  const [feedback, setFeedback] = React.useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const { data: branches = [] } = useQuery({
    queryKey: ['branches', activeBusinessId],
    queryFn: listBranches,
    enabled: Boolean(activeBusinessId),
  });

  const [entryDate, setEntryDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [branchId, setBranchId] = React.useState('');
  const [description, setDescription] = React.useState('');
  const [isAdjusting, setIsAdjusting] = React.useState(false);
  const [lines, setLines] = React.useState<DraftLine[]>([makeLine(), makeLine()]);

  React.useEffect(() => {
    if (!branchId && branches.length > 0) {
      const preferred =
        activeBranchId !== 'ALL'
          ? branches.find((b) => b.id === activeBranchId)
          : branches.find((b) => b.isHeadquarters) ?? branches[0];
      if (preferred) setBranchId(preferred.id);
    }
  }, [activeBranchId, branchId, branches]);

  const branchParam = activeBranchId !== 'ALL' ? activeBranchId : undefined;

  const { data: journalRes, isLoading } = useQuery({
    queryKey: ['journal-entries', activeBusinessId, branchParam, statusFilter, search],
    queryFn: () =>
      listJournalEntries({
        branchId: branchParam,
        status: statusFilter || undefined,
        search: search.trim() || undefined,
        limit: 50,
      }),
    enabled: Boolean(activeBusinessId),
  });

  const totalDebit = React.useMemo(
    () => lines.reduce((acc, l) => acc.plus(safeDecimal(l.debitAmount)), new Decimal(0)),
    [lines],
  );
  const totalCredit = React.useMemo(
    () => lines.reduce((acc, l) => acc.plus(safeDecimal(l.creditAmount)), new Decimal(0)),
    [lines],
  );
  const diff = totalDebit.minus(totalCredit).toDecimalPlaces(4);
  const isBalanced = totalDebit.greaterThan(0) && diff.isZero();

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ['journal-entries'] });
    void queryClient.invalidateQueries({ queryKey: ['trial-balance'] });
    void queryClient.invalidateQueries({ queryKey: ['general-ledger'] });
    void queryClient.invalidateQueries({ queryKey: ['statement-summary'] });
    void queryClient.invalidateQueries({ queryKey: ['accounting-periods'] });
  };

  const createMutation = useMutation({
    mutationFn: (postImmediately: boolean) =>
      createJournalEntry({
        branchId,
        entryDate,
        description: description.trim(),
        isAdjusting,
        postImmediately,
        lines: lines.map((l) => ({
          accountId: l.accountId,
          debitAmount: safeDecimal(l.debitAmount).toDecimalPlaces(4).toFixed(4),
          creditAmount: safeDecimal(l.creditAmount).toDecimalPlaces(4).toFixed(4),
          description: l.description.trim() || undefined,
        })),
      }),
    onSuccess: (created) => {
      setFeedback({
        kind: 'ok',
        text: `Journal entry ${created.entryNumber} saved as ${created.status}.`,
      });
      setDescription('');
      setIsAdjusting(false);
      setLines([makeLine(), makeLine()]);
      setShowComposer(false);
      invalidateAll();
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const postMutation = useMutation({
    mutationFn: (id: string) => postJournalEntry(id),
    onSuccess: (posted) => {
      setFeedback({ kind: 'ok', text: `Posted journal entry ${posted.entryNumber}.` });
      invalidateAll();
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const reverseMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      reverseJournalEntry(id, { reason }),
    onSuccess: (res) => {
      setFeedback({
        kind: 'ok',
        text: `Reversed ${res.original.entryNumber} with counter-entry ${res.reversal.entryNumber}.`,
      });
      setReversalTarget(null);
      setReversalReason('');
      invalidateAll();
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const deleteDraftMutation = useMutation({
    mutationFn: (id: string) => deleteDraftJournalEntry(id),
    onSuccess: (res) => {
      setFeedback({ kind: 'ok', text: `Deleted draft ${res.entryNumber}.` });
      invalidateAll();
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const updateLine = (key: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  };

  const canSubmitForm =
    Boolean(branchId) &&
    description.trim().length >= 3 &&
    lines.length >= 2 &&
    lines.every((l) => Boolean(l.accountId)) &&
    isBalanced;

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-sm ${
            feedback.kind === 'ok'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-red-200 bg-red-50 text-red-700'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            className="text-xs underline"
            onClick={() => setFeedback(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search entry # or description..."
            className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
          />
          <select
            aria-label="Filter journal status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as JournalEntryStatus | '')}
            className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
          >
            <option value="">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="POSTED">Posted</option>
            <option value="REVERSED">Reversed</option>
          </select>
        </div>

        <Button onClick={() => setShowComposer((prev) => !prev)}>
          <Plus className="mr-1.5 h-4 w-4" />
          {showComposer ? 'Close Composer' : 'New Journal Entry'}
        </Button>
      </div>

      {showComposer && (
        <Card className="border-everwise-teal/40">
          <CardHeader>
            <CardTitle className="text-base">Create Balanced Journal Entry</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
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
              <div>
                <label className="mb-1 block text-xs font-medium text-everwise-muted">Entry Date</label>
                <input
                  type="date"
                  value={entryDate}
                  onChange={(e) => setEntryDate(e.target.value)}
                  className="h-9 w-full rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark"
                />
              </div>
              <div className="flex items-end pb-1.5">
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={isAdjusting}
                    onChange={(e) => setIsAdjusting(e.target.checked)}
                    className="rounded border-everwise-border"
                  />
                  Adjusting Entry
                </label>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-everwise-muted">Description</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="e.g., Monthly shop rent paid in cash"
                className="h-9 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
              />
            </div>

            <div className="overflow-x-auto rounded-lg border border-everwise-border dark:border-[#233856]">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-everwise-muted dark:bg-navy-dark">
                  <tr>
                    <th className="px-3 py-2">Account</th>
                    <th className="px-3 py-2">Line Note</th>
                    <th className="px-3 py-2 text-right">Debit ({currency})</th>
                    <th className="px-3 py-2 text-right">Credit ({currency})</th>
                    <th className="w-10 px-2 py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-everwise-border dark:divide-[#233856]">
                  {lines.map((line) => (
                    <tr key={line.key}>
                      <td className="p-2">
                        <select
                          value={line.accountId}
                          onChange={(e) => updateLine(line.key, { accountId: e.target.value })}
                          className="h-9 w-full min-w-[200px] rounded-lg border border-everwise-border bg-white px-2 text-xs dark:border-[#233856] dark:bg-navy-dark"
                        >
                          <option value="">Select account...</option>
                          {accounts
                            .filter((a) => a.isActive)
                            .map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.code} — {a.name}
                              </option>
                            ))}
                        </select>
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          value={line.description}
                          onChange={(e) => updateLine(line.key, { description: e.target.value })}
                          placeholder="Optional"
                          className="h-9 w-full min-w-[140px] rounded-lg border border-everwise-border bg-white px-2 text-xs dark:border-[#233856] dark:bg-navy-dark"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={line.debitAmount}
                          onChange={(e) =>
                            updateLine(line.key, {
                              debitAmount: e.target.value,
                              creditAmount:
                                safeDecimal(e.target.value).greaterThan(0) ? '0' : line.creditAmount,
                            })
                          }
                          className="h-9 w-32 rounded-lg border border-everwise-border bg-white px-2 text-right text-xs tabular-nums dark:border-[#233856] dark:bg-navy-dark"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={line.creditAmount}
                          onChange={(e) =>
                            updateLine(line.key, {
                              creditAmount: e.target.value,
                              debitAmount:
                                safeDecimal(e.target.value).greaterThan(0) ? '0' : line.debitAmount,
                            })
                          }
                          className="h-9 w-32 rounded-lg border border-everwise-border bg-white px-2 text-right text-xs tabular-nums dark:border-[#233856] dark:bg-navy-dark"
                        />
                      </td>
                      <td className="p-2 text-center">
                        {lines.length > 2 && (
                          <button
                            type="button"
                            onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                            className="text-everwise-muted hover:text-red-600"
                            aria-label="Remove line"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setLines((prev) => [...prev, makeLine()])}
              >
                <Plus className="mr-1.5 h-3.5 w-3.5" />
                Add Line
              </Button>

              <div className="flex flex-wrap items-center gap-4 text-xs font-medium tabular-nums">
                <span>Debits: {formatCurrency(totalDebit.toFixed(4), currency)}</span>
                <span>Credits: {formatCurrency(totalCredit.toFixed(4), currency)}</span>
                {isBalanced ? (
                  <span className="flex items-center gap-1 text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" /> Balanced
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-red-600">
                    <AlertCircle className="h-4 w-4" /> Diff: {formatCurrency(diff.abs().toFixed(4), currency)}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={!canSubmitForm || createMutation.isPending}
                onClick={() => createMutation.mutate(false)}
              >
                Save Draft
              </Button>
              {canPost && (
                <Button
                  type="button"
                  disabled={!canSubmitForm || createMutation.isPending}
                  onClick={() => createMutation.mutate(true)}
                >
                  Post Entry Atomically
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {reversalTarget && (
        <Card className="border-amber-300 bg-amber-50/40 dark:bg-amber-950/20">
          <CardHeader>
            <CardTitle className="text-sm">
              Reverse Posted Entry {reversalTarget.entryNumber}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-everwise-muted">
              Posted entries are immutable. Reversing creates a permanent counter-entry with debits and credits swapped.
            </p>
            <input
              type="text"
              value={reversalReason}
              onChange={(e) => setReversalReason(e.target.value)}
              placeholder="Required audit reason (min 5 characters)..."
              className="h-9 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setReversalTarget(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={reversalReason.trim().length < 5 || reverseMutation.isPending}
                onClick={() =>
                  reverseMutation.mutate({
                    id: reversalTarget.id,
                    reason: reversalReason.trim(),
                  })
                }
              >
                Confirm Reversal
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <p className="p-6 text-sm text-everwise-muted">Loading journal entries...</p>
          ) : !journalRes?.data.length ? (
            <p className="p-6 text-sm text-everwise-muted">
              No journal entries recorded yet. Create a balanced entry above to start posting to the ledger.
            </p>
          ) : (
            <div className="divide-y divide-everwise-border dark:divide-[#233856]">
              {journalRes.data.map((entry) => {
                const expanded = expandedId === entry.id;
                return (
                  <div key={entry.id} className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setExpandedId(expanded ? null : entry.id)}
                        className="flex flex-1 items-center gap-3 text-left"
                      >
                        {expanded ? (
                          <ChevronUp className="h-4 w-4 text-everwise-muted" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-everwise-muted" />
                        )}
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold">{entry.entryNumber}</span>
                            {statusBadge(entry.status)}
                            <span className="text-xs text-everwise-muted">{entry.entryDate}</span>
                            <span className="text-xs text-everwise-muted">{entry.branch.code}</span>
                          </div>
                          <p className="mt-0.5 text-sm font-medium">{entry.description}</p>
                        </div>
                      </button>

                      <div className="flex items-center gap-3">
                        <span className="font-mono text-sm font-semibold tabular-nums">
                          {formatCurrency(entry.totalDebit, currency)}
                        </span>
                        {entry.status === 'DRAFT' && canPost && (
                          <Button
                            size="sm"
                            disabled={postMutation.isPending}
                            onClick={() => postMutation.mutate(entry.id)}
                          >
                            Post
                          </Button>
                        )}
                        {entry.status === 'DRAFT' && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={deleteDraftMutation.isPending}
                            onClick={() => deleteDraftMutation.mutate(entry.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {entry.status === 'POSTED' && canReverse && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setReversalTarget(entry);
                              setReversalReason('');
                            }}
                          >
                            <RotateCcw className="mr-1 h-3.5 w-3.5" />
                            Reverse
                          </Button>
                        )}
                      </div>
                    </div>

                    {expanded && (
                      <div className="mt-3 overflow-x-auto rounded-lg border border-everwise-border dark:border-[#233856]">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 text-left uppercase text-everwise-muted dark:bg-navy-dark">
                            <tr>
                              <th className="px-3 py-2">Account</th>
                              <th className="px-3 py-2">Note</th>
                              <th className="px-3 py-2 text-right">Debit</th>
                              <th className="px-3 py-2 text-right">Credit</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-everwise-border dark:divide-[#233856]">
                            {entry.lines.map((line) => (
                              <tr key={line.id}>
                                <td className="px-3 py-2 font-medium">
                                  {line.account.code} — {line.account.name}
                                </td>
                                <td className="px-3 py-2 text-everwise-muted">
                                  {line.description || '—'}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">
                                  {line.debitAmount !== '0.0000'
                                    ? formatCurrency(line.debitAmount, currency)
                                    : '—'}
                                </td>
                                <td className="px-3 py-2 text-right font-mono tabular-nums">
                                  {line.creditAmount !== '0.0000'
                                    ? formatCurrency(line.creditAmount, currency)
                                    : '—'}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
