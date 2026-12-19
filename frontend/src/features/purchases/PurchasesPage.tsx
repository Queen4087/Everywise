import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { PackagePlus } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { formatCurrency } from '@/lib/format';
import { extractApiErrorMessage } from '@/services/apiClient';
import { listBranches } from '@/services/business.service';
import {
  createPurchase,
  listProducts,
  listPurchases,
  listSuppliers,
} from '@/services/commerce.service';
import { listFinancialAccounts } from '@/services/finance.service';

export function PurchasesPage() {
  const { activeBusinessId, activeBranchId, activeMembership, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = activeMembership?.business.baseCurrency ?? 'ETB';
  const branchParam = activeBranchId !== 'ALL' ? activeBranchId : undefined;
  const canCreate = hasPermission('purchases:create');

  const [branchId, setBranchId] = React.useState('');
  const [productId, setProductId] = React.useState('');
  const [quantity, setQuantity] = React.useState('');
  const [unitCost, setUnitCost] = React.useState('');
  const [taxRate, setTaxRate] = React.useState('0');
  const [paymentType, setPaymentType] = React.useState<'CASH' | 'CREDIT'>('CREDIT');
  const [supplierId, setSupplierId] = React.useState('');
  const [financialAccountId, setFinancialAccountId] = React.useState('');
  const [feedback, setFeedback] = React.useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const { data: branches = [] } = useQuery({ queryKey: ['branches', activeBusinessId], queryFn: listBranches, enabled: Boolean(activeBusinessId) });
  const { data: products = [] } = useQuery({ queryKey: ['products', activeBusinessId], queryFn: () => listProducts(), enabled: Boolean(activeBusinessId) });
  const { data: suppliers = [] } = useQuery({ queryKey: ['suppliers', activeBusinessId], queryFn: listSuppliers, enabled: Boolean(activeBusinessId) });
  const { data: accounts = [] } = useQuery({ queryKey: ['financial-accounts', activeBusinessId], queryFn: listFinancialAccounts, enabled: Boolean(activeBusinessId) });
  const { data: purchases = [] } = useQuery({ queryKey: ['purchases', activeBusinessId, branchParam], queryFn: () => listPurchases(branchParam), enabled: Boolean(activeBusinessId) });

  React.useEffect(() => {
    if (!branchId && branches.length > 0) setBranchId(branches[0].id);
    if (!productId && products.length > 0) setProductId(products[0].id);
    if (!financialAccountId && accounts.length > 0) setFinancialAccountId(accounts[0].id);
  }, [accounts, branchId, branches, financialAccountId, productId, products]);

  const purchaseMutation = useMutation({
    mutationFn: () =>
      createPurchase({
        branchId,
        purchaseDate: new Date().toISOString().slice(0, 10),
        paymentType,
        supplierId: supplierId || undefined,
        financialAccountId: paymentType === 'CASH' ? financialAccountId : undefined,
        items: [{ productId, quantity: quantity.trim(), unitCost: unitCost.trim(), taxRatePercent: taxRate.trim() || '0' }],
      }),
    onSuccess: (res) => {
      const r = res as { purchaseNumber: string; totalAmount: string };
      setFeedback({ kind: 'ok', text: `Purchase ${r.purchaseNumber} received into FIFO inventory (${formatCurrency(r.totalAmount, currency)}).` });
      setQuantity('');
      setUnitCost('');
      void queryClient.invalidateQueries({ queryKey: ['purchases'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory-balances'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Purchases &amp; Supplier Bills</h1>
          <p className="mt-1 text-sm text-everwise-muted">
            Every purchase creates a new FIFO cost layer at net unit cost and posts Inventory Asset (1200) atomically.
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
                <PackagePlus className="h-4 w-4 text-everwise-teal" />
                Record Inventory Purchase
              </CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 sm:grid-cols-4">
              <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <select value={productId} onChange={(e) => setProductId(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <input placeholder="Qty" value={quantity} onChange={(e) => setQuantity(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark" />
              <input placeholder={`Net Unit Cost (${currency})`} value={unitCost} onChange={(e) => setUnitCost(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark" />
              <select value={paymentType} onChange={(e) => setPaymentType(e.target.value as 'CASH' | 'CREDIT')} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                <option value="CREDIT">Credit (Accounts Payable)</option>
                <option value="CASH">Cash / Immediate Payment</option>
              </select>
              {paymentType === 'CASH' ? (
                <select value={financialAccountId} onChange={(e) => setFinancialAccountId(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </select>
              ) : (
                <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                  <option value="">Select Supplier (Required)</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              )}
              <input placeholder="Input VAT % (e.g., 15)" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark" />
              <Button disabled={!productId || !quantity.trim() || !unitCost.trim() || (paymentType === 'CREDIT' && !supplierId) || purchaseMutation.isPending} onClick={() => purchaseMutation.mutate()}>
                Receive &amp; Post
              </Button>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-everwise-muted dark:bg-navy-dark">
                <tr>
                  <th className="px-4 py-3">Purchase # / Date</th>
                  <th className="px-4 py-3">Branch / Supplier</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-everwise-border dark:divide-[#233856]">
                {purchases.length === 0 ? (
                  <tr><td colSpan={4} className="px-4 py-6 text-center text-everwise-muted">No purchases recorded yet.</td></tr>
                ) : (
                  purchases.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2.5">
                        <p className="font-mono text-xs font-semibold">{p.purchaseNumber}</p>
                        <p className="text-xs text-everwise-muted">{p.purchaseDate}</p>
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="text-xs font-semibold">{p.branch.name}</p>
                        <p className="text-xs text-everwise-muted">{p.supplier?.name ?? 'Direct Purchase'}</p>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge variant={p.paymentType === 'CREDIT' ? 'warning' : 'success'}>{p.paymentType}</Badge>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">{formatCurrency(p.totalAmount, currency)}</td>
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
