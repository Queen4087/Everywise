import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShoppingBag } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { formatCurrency } from '@/lib/format';
import { extractApiErrorMessage } from '@/services/apiClient';
import { listBranches } from '@/services/business.service';
import {
  createSale,
  listCustomers,
  listProducts,
  listSales,
} from '@/services/commerce.service';
import { listFinancialAccounts } from '@/services/finance.service';

export function SalesPage() {
  const { activeBusinessId, activeBranchId, activeMembership, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = activeMembership?.business.baseCurrency ?? 'ETB';
  const branchParam = activeBranchId !== 'ALL' ? activeBranchId : undefined;
  const canCreate = hasPermission('sales:create');

  const [branchId, setBranchId] = React.useState('');
  const [productId, setProductId] = React.useState('');
  const [quantity, setQuantity] = React.useState('1');
  const [unitPrice, setUnitPrice] = React.useState('');
  const [paymentType, setPaymentType] = React.useState<'CASH' | 'CREDIT'>('CASH');
  const [customerId, setCustomerId] = React.useState('');
  const [financialAccountId, setFinancialAccountId] = React.useState('');
  const [taxRate, setTaxRate] = React.useState('0');
  const [feedback, setFeedback] = React.useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const { data: branches = [] } = useQuery({ queryKey: ['branches', activeBusinessId], queryFn: listBranches, enabled: Boolean(activeBusinessId) });
  const { data: products = [] } = useQuery({ queryKey: ['products', activeBusinessId], queryFn: () => listProducts(), enabled: Boolean(activeBusinessId) });
  const { data: customers = [] } = useQuery({ queryKey: ['customers', activeBusinessId], queryFn: listCustomers, enabled: Boolean(activeBusinessId) });
  const { data: accounts = [] } = useQuery({ queryKey: ['financial-accounts', activeBusinessId], queryFn: listFinancialAccounts, enabled: Boolean(activeBusinessId) });
  const { data: sales = [] } = useQuery({ queryKey: ['sales', activeBusinessId, branchParam], queryFn: () => listSales(branchParam), enabled: Boolean(activeBusinessId) });

  React.useEffect(() => {
    if (!branchId && branches.length > 0) setBranchId(branches[0].id);
    if (!productId && products.length > 0) setProductId(products[0].id);
    if (!financialAccountId && accounts.length > 0) setFinancialAccountId(accounts[0].id);
  }, [accounts, branchId, branches, financialAccountId, productId, products]);

  const saleMutation = useMutation({
    mutationFn: () =>
      createSale({
        branchId,
        saleDate: new Date().toISOString().slice(0, 10),
        paymentType,
        customerId: paymentType === 'CREDIT' ? customerId : customerId || undefined,
        financialAccountId: paymentType === 'CASH' ? financialAccountId : undefined,
        items: [
          {
            productId,
            quantity: quantity.trim(),
            unitPrice: unitPrice.trim() || undefined,
            taxRatePercent: taxRate.trim() || '0',
          },
        ],
      }),
    onSuccess: (res) => {
      const r = res as { saleNumber: string; totalAmount: string; totalCogs: string };
      setFeedback({
        kind: 'ok',
        text: `Sale ${r.saleNumber} posted (${formatCurrency(r.totalAmount, currency)} • FIFO COGS ${formatCurrency(r.totalCogs, currency)}).`,
      });
      setQuantity('1');
      setUnitPrice('');
      void queryClient.invalidateQueries({ queryKey: ['sales'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory-balances'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Sales &amp; Invoicing</h1>
          <p className="mt-1 text-sm text-everwise-muted">
            Cash sales debit your till/wallet immediately; credit sales stay in Accounts Receivable (1100) until collected.
          </p>
        </div>

        {feedback && (
          <div className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-sm ${feedback.kind === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
            <span>{feedback.text}</span>
            <button type="button" className="text-xs underline" onClick={() => setFeedback(null)}>Dismiss</button>
          </div>
        )}

        {canCreate && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShoppingBag className="h-4 w-4 text-everwise-teal" />
                Record Sale (FIFO COGS Auto-Posted)
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-4">
              <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <select value={productId} onChange={(e) => setProductId(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({formatCurrency(p.sellingPrice, currency)})</option>)}
              </select>
              <input placeholder="Qty" value={quantity} onChange={(e) => setQuantity(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark" />
              <input placeholder="VAT % (e.g., 15)" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark" />
              <select value={paymentType} onChange={(e) => setPaymentType(e.target.value as 'CASH' | 'CREDIT')} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                <option value="CASH">Cash / Immediate Payment</option>
                <option value="CREDIT">Credit Sale (Accounts Receivable)</option>
              </select>
              {paymentType === 'CASH' ? (
                <select value={financialAccountId} onChange={(e) => setFinancialAccountId(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              ) : (
                <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                  <option value="">Select Customer (Required)</option>
                  {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
              <input placeholder="Override unit price (optional)" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark" />
              <Button disabled={!productId || !quantity.trim() || (paymentType === 'CREDIT' && !customerId) || saleMutation.isPending} onClick={() => saleMutation.mutate()}>
                Post Sale
              </Button>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-everwise-muted dark:bg-navy-dark">
                <tr>
                  <th className="px-4 py-3">Sale # / Date</th>
                  <th className="px-4 py-3">Branch / Customer</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">FIFO COGS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-everwise-border dark:divide-[#233856]">
                {sales.length === 0 ? (
                  <tr><td colSpan={5} className="px-4 py-6 text-center text-everwise-muted">No sales recorded yet.</td></tr>
                ) : (
                  sales.map((s) => (
                    <tr key={s.id}>
                      <td className="px-4 py-2.5">
                        <p className="font-mono text-xs font-semibold">{s.saleNumber}</p>
                        <p className="text-xs text-everwise-muted">{s.saleDate}</p>
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="text-xs font-semibold">{s.branch.name}</p>
                        <p className="text-xs text-everwise-muted">{s.customer?.name ?? 'Walk-in'}</p>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge variant={s.paymentType === 'CREDIT' ? 'warning' : 'success'}>{s.paymentType}</Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">{formatCurrency(s.totalAmount, currency)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-everwise-muted">{formatCurrency(s.totalCogs, currency)}</td>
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
