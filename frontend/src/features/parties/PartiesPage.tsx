import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { formatCurrency } from '@/lib/format';
import { extractApiErrorMessage } from '@/services/apiClient';
import { listBranches } from '@/services/business.service';
import {
  createCustomer,
  createSupplier,
  getInvoiceAging,
  listCustomers,
  listSuppliers,
  recordCustomerPayment,
  recordSupplierPayment,
} from '@/services/commerce.service';
import { listFinancialAccounts } from '@/services/finance.service';

export function PartiesPage() {
  const { activeBusinessId, activeBranchId, activeMembership } = useAuth();
  const queryClient = useQueryClient();
  const currency = activeMembership?.business.baseCurrency ?? 'ETB';
  const branchParam = activeBranchId !== 'ALL' ? activeBranchId : undefined;

  const [tab, setTab] = React.useState<'customers' | 'suppliers' | 'aging'>('customers');
  const [agingType, setAgingType] = React.useState<'RECEIVABLE' | 'PAYABLE'>('RECEIVABLE');
  const [code, setCode] = React.useState('');
  const [name, setName] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [payInvoice, setPayInvoice] = React.useState<{
    id: string;
    partyId: string;
    invoiceNumber: string;
    balanceDue: string;
    type: 'RECEIVABLE' | 'PAYABLE';
  } | null>(null);
  const [payAmount, setPayAmount] = React.useState('');
  const [payAccountId, setPayAccountId] = React.useState('');
  const [feedback, setFeedback] = React.useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const { data: branches = [] } = useQuery({ queryKey: ['branches', activeBusinessId], queryFn: listBranches, enabled: Boolean(activeBusinessId) });
  const { data: accounts = [] } = useQuery({ queryKey: ['financial-accounts', activeBusinessId], queryFn: listFinancialAccounts, enabled: Boolean(activeBusinessId) });
  const { data: customers = [] } = useQuery({ queryKey: ['customers', activeBusinessId], queryFn: listCustomers, enabled: Boolean(activeBusinessId) });
  const { data: suppliers = [] } = useQuery({ queryKey: ['suppliers', activeBusinessId], queryFn: listSuppliers, enabled: Boolean(activeBusinessId) });
  const { data: aging } = useQuery({
    queryKey: ['invoice-aging', activeBusinessId, agingType, branchParam],
    queryFn: () => getInvoiceAging(agingType, branchParam),
    enabled: Boolean(activeBusinessId) && tab === 'aging',
  });

  React.useEffect(() => {
    if (!payAccountId && accounts.length > 0) setPayAccountId(accounts[0].id);
  }, [accounts, payAccountId]);

  const createMutation = useMutation({
    mutationFn: () =>
      tab === 'customers'
        ? createCustomer({ code: code.trim(), name: name.trim(), phone: phone.trim() || undefined })
        : createSupplier({ code: code.trim(), name: name.trim(), phone: phone.trim() || undefined }),
    onSuccess: () => {
      setFeedback({ kind: 'ok', text: `Saved ${name.trim()}.` });
      setCode('');
      setName('');
      setPhone('');
      void queryClient.invalidateQueries({ queryKey: [tab] });
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const payMutation = useMutation({
    mutationFn: () => {
      if (!payInvoice || !branches[0]) throw new Error('Missing invoice or branch');
      const payload = {
        branchId: branchParam ?? branches[0].id,
        invoiceId: payInvoice.id,
        paymentDate: new Date().toISOString().slice(0, 10),
        amount: payAmount.trim(),
        financialAccountId: payAccountId,
      };
      return payInvoice.type === 'RECEIVABLE'
        ? recordCustomerPayment(payInvoice.partyId, payload)
        : recordSupplierPayment(payInvoice.partyId, payload);
    },
    onSuccess: () => {
      setFeedback({ kind: 'ok', text: 'Payment posted cleanly to AR/AP without double-counting revenue.' });
      setPayInvoice(null);
      setPayAmount('');
      void queryClient.invalidateQueries({ queryKey: ['invoice-aging'] });
      void queryClient.invalidateQueries({ queryKey: ['customers'] });
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Customers, Suppliers &amp; AR/AP Aging</h1>
          <p className="mt-1 text-sm text-everwise-muted">
            Track receivables, payables, aging buckets (0–30, 31–60, 61–90, 90+), and record invoice settlements.
          </p>
        </div>

        {feedback && (
          <div className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-sm ${feedback.kind === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
            <span>{feedback.text}</span>
            <button type="button" className="text-xs underline" onClick={() => setFeedback(null)}>Dismiss</button>
          </div>
        )}

        <div className="flex flex-wrap gap-2 border-b border-everwise-border pb-3 dark:border-[#233856]">
          <button type="button" onClick={() => setTab('customers')} className={`rounded-lg px-3.5 py-2 text-sm font-medium ${tab === 'customers' ? 'bg-navy-deep text-everwise-teal' : 'text-everwise-muted'}`}>Customers ({customers.length})</button>
          <button type="button" onClick={() => setTab('suppliers')} className={`rounded-lg px-3.5 py-2 text-sm font-medium ${tab === 'suppliers' ? 'bg-navy-deep text-everwise-teal' : 'text-everwise-muted'}`}>Suppliers ({suppliers.length})</button>
          <button type="button" onClick={() => setTab('aging')} className={`rounded-lg px-3.5 py-2 text-sm font-medium ${tab === 'aging' ? 'bg-navy-deep text-everwise-teal' : 'text-everwise-muted'}`}>AR / AP Aging</button>
        </div>

        {(tab === 'customers' || tab === 'suppliers') && (
          <div className="space-y-4">
            <Card>
              <CardHeader><CardTitle className="text-sm">Add {tab === 'customers' ? 'Customer' : 'Supplier'}</CardTitle></CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-4">
                <input placeholder="Code (e.g., CUST-001)" value={code} onChange={(e) => setCode(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark" />
                <input placeholder="Full name / Company" value={name} onChange={(e) => setName(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark" />
                <input placeholder="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark" />
                <Button disabled={!code.trim() || !name.trim() || createMutation.isPending} onClick={() => createMutation.mutate()}>Save</Button>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="overflow-x-auto p-0">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase text-everwise-muted dark:bg-navy-dark">
                    <tr>
                      <th className="px-4 py-3">Code</th>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Phone</th>
                      <th className="px-4 py-3 text-right">Open Invoices</th>
                      <th className="px-4 py-3 text-right">Outstanding</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-everwise-border dark:divide-[#233856]">
                    {(tab === 'customers' ? customers : suppliers).map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-2.5 font-mono text-xs font-semibold">{p.code}</td>
                        <td className="px-4 py-2.5 font-medium">{p.name}</td>
                        <td className="px-4 py-2.5 text-xs text-everwise-muted">{p.phone || '—'}</td>
                        <td className="px-4 py-2.5 text-right text-xs">{p.openInvoiceCount}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                          {formatCurrency(p.outstandingBalance, currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>
        )}

        {tab === 'aging' && (
          <div className="space-y-4">
            <div className="flex gap-2">
              <Button size="sm" variant={agingType === 'RECEIVABLE' ? 'default' : 'outline'} onClick={() => setAgingType('RECEIVABLE')}>Receivables (AR)</Button>
              <Button size="sm" variant={agingType === 'PAYABLE' ? 'default' : 'outline'} onClick={() => setAgingType('PAYABLE')}>Payables (AP)</Button>
            </div>

            {aging && (
              <>
                <div className="grid gap-3 sm:grid-cols-4">
                  {(['0-30', '31-60', '61-90', '90+'] as const).map((b) => (
                    <Card key={b}>
                      <CardContent className="pt-4">
                        <p className="text-xs text-everwise-muted">{b} Days</p>
                        <p className="mt-1 font-display text-lg font-bold tabular-nums">{formatCurrency(aging.buckets[b], currency)}</p>
                      </CardContent>
                    </Card>
                  ))}
                </div>

                {payInvoice && (
                  <Card className="border-everwise-teal/50">
                    <CardContent className="flex flex-wrap items-center gap-3 pt-4">
                      <span className="text-xs font-semibold">Settle {payInvoice.invoiceNumber}</span>
                      <input value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder={`Max ${payInvoice.balanceDue}`} className="h-9 w-36 rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark" />
                      <select value={payAccountId} onChange={(e) => setPayAccountId(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                        {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                      <Button size="sm" onClick={() => payMutation.mutate()}>Record Payment</Button>
                      <Button size="sm" variant="outline" onClick={() => setPayInvoice(null)}>Cancel</Button>
                    </CardContent>
                  </Card>
                )}

                <Card>
                  <CardContent className="overflow-x-auto p-0">
                    <table className="w-full text-sm">
                      <thead className="bg-slate-50 text-left text-xs uppercase text-everwise-muted dark:bg-navy-dark">
                        <tr>
                          <th className="px-4 py-3">Invoice</th>
                          <th className="px-4 py-3">Party</th>
                          <th className="px-4 py-3">Due / Bucket</th>
                          <th className="px-4 py-3 text-right">Balance Due</th>
                          <th className="px-4 py-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-everwise-border dark:divide-[#233856]">
                        {aging.invoices.length === 0 ? (
                          <tr><td colSpan={5} className="px-4 py-6 text-center text-everwise-muted">No open invoices.</td></tr>
                        ) : (
                          aging.invoices.map((inv) => (
                            <tr key={inv.id}>
                              <td className="px-4 py-2.5 font-mono text-xs font-semibold">{inv.invoiceNumber}</td>
                              <td className="px-4 py-2.5">{inv.partyName}</td>
                              <td className="px-4 py-2.5 text-xs">
                                {inv.dueDate} <Badge variant={inv.bucket === '90+' ? 'error' : 'warning'}>{inv.bucket}</Badge>
                              </td>
                              <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">{formatCurrency(inv.balanceDue, currency)}</td>
                              <td className="px-4 py-2.5 text-right">
                                {inv.partyId && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setPayInvoice({ id: inv.id, partyId: inv.partyId!, invoiceNumber: inv.invoiceNumber, balanceDue: inv.balanceDue, type: agingType });
                                      setPayAmount(inv.balanceDue);
                                    }}
                                  >
                                    Pay
                                  </Button>
                                )}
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
      </div>
    </AppShell>
  );
}
