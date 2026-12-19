import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowLeftRight, Boxes, Plus, Upload } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { formatCurrency } from '@/lib/format';
import { extractApiErrorMessage } from '@/services/apiClient';
import { listBranches } from '@/services/business.service';
import {
  adjustInventoryStock,
  createProduct,
  createStockTransfer,
  importProductsCsv,
  listInventoryBalances,
  listProducts,
  type ProductCsvImportResponse,
} from '@/services/commerce.service';

export function InventoryPage() {
  const { activeBusinessId, activeBranchId, activeMembership, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = activeMembership?.business.baseCurrency ?? 'ETB';
  const branchParam = activeBranchId !== 'ALL' ? activeBranchId : undefined;

  const canManageProducts = hasPermission('inventory:products:manage');
  const canAdjust = hasPermission('inventory:adjust');
  const canTransfer = hasPermission('inventory:movements:manage');

  const [tab, setTab] = React.useState<'products' | 'balances' | 'transfers'>('products');
  const [feedback, setFeedback] = React.useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // New Product
  const [name, setName] = React.useState('');
  const [sku, setSku] = React.useState('');
  const [unit, setUnit] = React.useState('pcs');
  const [sellingPrice, setSellingPrice] = React.useState('');
  const [defaultCost, setDefaultCost] = React.useState('');

  // Adjustment
  const [adjBranchId, setAdjBranchId] = React.useState('');
  const [adjProductId, setAdjProductId] = React.useState('');
  const [adjType, setAdjType] = React.useState<'OPENING' | 'COUNT_GAIN' | 'COUNT_LOSS' | 'DAMAGED'>('OPENING');
  const [adjQty, setAdjQty] = React.useState('');
  const [adjCost, setAdjCost] = React.useState('');
  const [adjReason, setAdjReason] = React.useState('');

  // Transfer
  const [fromBranchId, setFromBranchId] = React.useState('');
  const [toBranchId, setToBranchId] = React.useState('');
  const [trfProductId, setTrfProductId] = React.useState('');
  const [trfQty, setTrfQty] = React.useState('');

  // CSV Import (dryRun preview -> commit)
  const [csvText, setCsvText] = React.useState('');
  const [importPreview, setImportPreview] = React.useState<ProductCsvImportResponse | null>(null);

  const { data: branches = [] } = useQuery({
    queryKey: ['branches', activeBusinessId],
    queryFn: listBranches,
    enabled: Boolean(activeBusinessId),
  });
  const { data: products = [] } = useQuery({
    queryKey: ['products', activeBusinessId],
    queryFn: () => listProducts(),
    enabled: Boolean(activeBusinessId),
  });
  const { data: balances = [] } = useQuery({
    queryKey: ['inventory-balances', activeBusinessId, branchParam],
    queryFn: () => listInventoryBalances(branchParam),
    enabled: Boolean(activeBusinessId),
  });

  React.useEffect(() => {
    if (!adjBranchId && branches.length > 0) setAdjBranchId(branches[0].id);
    if (!fromBranchId && branches.length > 0) setFromBranchId(branches[0].id);
    if (!toBranchId && branches.length > 1) setToBranchId(branches[1].id);
    if (!adjProductId && products.length > 0) setAdjProductId(products[0].id);
    if (!trfProductId && products.length > 0) setTrfProductId(products[0].id);
  }, [adjBranchId, adjProductId, branches, fromBranchId, products, toBranchId, trfProductId]);

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['products'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory-balances'] });
    void queryClient.invalidateQueries({ queryKey: ['trial-balance'] });
  };

  const createProdMutation = useMutation({
    mutationFn: () =>
      createProduct({
        name: name.trim(),
        sku: sku.trim(),
        unit: unit.trim() || 'pcs',
        sellingPrice: sellingPrice.trim(),
        defaultPurchaseCost: defaultCost.trim() || undefined,
      }),
    onSuccess: () => {
      setFeedback({ kind: 'ok', text: `Created product "${name.trim()}".` });
      setName('');
      setSku('');
      setSellingPrice('');
      setDefaultCost('');
      invalidate();
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const adjustMutation = useMutation({
    mutationFn: () =>
      adjustInventoryStock({
        branchId: adjBranchId,
        productId: adjProductId,
        adjustmentType: adjType,
        quantity: adjQty.trim(),
        unitCost: adjType === 'OPENING' || adjType === 'COUNT_GAIN' ? adjCost.trim() : undefined,
        reason: adjReason.trim() || 'Stock count adjustment',
      }),
    onSuccess: () => {
      setFeedback({ kind: 'ok', text: 'Stock adjusted and posted to GL.' });
      setAdjQty('');
      setAdjCost('');
      setAdjReason('');
      invalidate();
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const transferMutation = useMutation({
    mutationFn: () =>
      createStockTransfer({
        fromBranchId,
        toBranchId,
        transferDate: new Date().toISOString().slice(0, 10),
        notes: 'Inter-branch stock transfer',
        items: [{ productId: trfProductId, quantity: trfQty.trim() }],
      }),
    onSuccess: (res) => {
      setFeedback({
        kind: 'ok',
        text: `Transfer ${(res as { transferNumber: string }).transferNumber} completed via Inter-Branch Clearing (1400).`,
      });
      setTrfQty('');
      invalidate();
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Products &amp; FIFO Inventory</h1>
          <p className="mt-1 text-sm text-everwise-muted">
            Track SKU catalog, per-branch FIFO stock valuation, low-stock alerts, and inter-branch clearing transfers.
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

        <div className="flex flex-wrap gap-2 border-b border-everwise-border pb-3 dark:border-[#233856]">
          <button
            type="button"
            onClick={() => setTab('products')}
            className={`rounded-lg px-3.5 py-2 text-sm font-medium ${tab === 'products' ? 'bg-navy-deep text-everwise-teal' : 'text-everwise-muted'}`}
          >
            Products ({products.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('balances')}
            className={`rounded-lg px-3.5 py-2 text-sm font-medium ${tab === 'balances' ? 'bg-navy-deep text-everwise-teal' : 'text-everwise-muted'}`}
          >
            FIFO Stock Balances
          </button>
          <button
            type="button"
            onClick={() => setTab('transfers')}
            className={`rounded-lg px-3.5 py-2 text-sm font-medium ${tab === 'transfers' ? 'bg-navy-deep text-everwise-teal' : 'text-everwise-muted'}`}
          >
            Adjust &amp; Transfer
          </button>
        </div>

        {tab === 'products' && (
          <div className="space-y-4">
            {canManageProducts && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Plus className="h-4 w-4 text-everwise-teal" />
                    Add Product
                  </CardTitle>
                </CardHeader>
                <CardContent className="grid gap-3 sm:grid-cols-6">
                  <input
                    placeholder="Product name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm sm:col-span-2 dark:border-[#233856] dark:bg-navy-dark"
                  />
                  <input
                    placeholder="SKU"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  />
                  <input
                    placeholder="Unit (pcs/kg/bag)"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark"
                  />
                  <input
                    placeholder={`Sell price (${currency})`}
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark"
                  />
                  <Button
                    disabled={!name.trim() || !sku.trim() || !sellingPrice.trim() || createProdMutation.isPending}
                    onClick={() => createProdMutation.mutate()}
                  >
                    Save
                  </Button>
                </CardContent>
              </Card>
            )}

            <Card>
              <CardContent className="overflow-x-auto p-0">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase text-everwise-muted dark:bg-navy-dark">
                    <tr>
                      <th className="px-4 py-3">SKU</th>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3 text-right">Sell Price</th>
                      <th className="px-4 py-3 text-right">On Hand</th>
                      <th className="px-4 py-3 text-right">FIFO Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-everwise-border dark:divide-[#233856]">
                    {products.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-everwise-muted">
                          No products yet. Add your first SKU above.
                        </td>
                      </tr>
                    ) : (
                      products.map((p) => (
                        <tr key={p.id}>
                          <td className="px-4 py-2.5 font-mono text-xs font-semibold">{p.sku}</td>
                          <td className="px-4 py-2.5">
                            {p.name} <span className="text-xs text-everwise-muted">({p.unit})</span>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                            {formatCurrency(p.sellingPrice, currency)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                            {Number(p.totalQuantityOnHand).toFixed(2)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                            {formatCurrency(p.totalStockValue, currency)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </CardContent>
            </Card>

            {canManageProducts && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Upload className="h-4 w-4 text-everwise-teal" />
                    Bulk CSV Product Import (Dry-Run Validation)
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-xs text-everwise-muted">
                    Columns: <code className="rounded bg-slate-100 px-1 py-0.5 dark:bg-navy-dark">name,sku,sellingPrice,defaultPurchaseCost,unit,minStockLevel</code>
                  </p>
                  <textarea
                    rows={4}
                    value={csvText}
                    onChange={(e) => {
                      setCsvText(e.target.value);
                      setImportPreview(null);
                    }}
                    placeholder={'name,sku,sellingPrice,defaultPurchaseCost,unit,minStockLevel\nSugar 50kg,SUG-50,4100,3600,bag,5'}
                    className="w-full rounded-lg border border-everwise-border bg-white p-2.5 font-mono text-xs dark:border-[#233856] dark:bg-navy-dark"
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={csvText.trim().length < 5}
                      onClick={async () => {
                        try {
                          const res = await importProductsCsv({ csvText, dryRun: true });
                          setImportPreview(res);
                          setFeedback({
                            kind: res.errorCount === 0 ? 'ok' : 'err',
                            text: `Dry-run: ${res.validCount} valid row(s), ${res.errorCount} error(s).`,
                          });
                        } catch (e) {
                          setFeedback({ kind: 'err', text: extractApiErrorMessage(e) });
                        }
                      }}
                    >
                      Validate (Dry Run)
                    </Button>
                    <Button
                      size="sm"
                      disabled={!importPreview || importPreview.validCount === 0}
                      onClick={async () => {
                        try {
                          const res = await importProductsCsv({ csvText, dryRun: false });
                          setImportPreview(res);
                          setCsvText('');
                          invalidate();
                          setFeedback({
                            kind: 'ok',
                            text: `Imported ${res.importedCount} product(s) successfully.`,
                          });
                        } catch (e) {
                          setFeedback({ kind: 'err', text: extractApiErrorMessage(e) });
                        }
                      }}
                    >
                      Commit Import
                    </Button>
                  </div>
                  {importPreview && importPreview.errors.length > 0 && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                      {importPreview.errors.slice(0, 5).map((er) => (
                        <p key={`${er.rowNumber}-${er.message}`}>
                          Row {er.rowNumber}: {er.message}
                        </p>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {tab === 'balances' && (
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase text-everwise-muted dark:bg-navy-dark">
                  <tr>
                    <th className="px-4 py-3">Branch</th>
                    <th className="px-4 py-3">Product</th>
                    <th className="px-4 py-3 text-right">Qty On Hand</th>
                    <th className="px-4 py-3 text-right">FIFO Value</th>
                    <th className="px-4 py-3">Alert</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-everwise-border dark:divide-[#233856]">
                  {balances.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-everwise-muted">
                        No FIFO stock layers yet. Record a Purchase or Opening Adjustment.
                      </td>
                    </tr>
                  ) : (
                    balances.map((b) => (
                      <tr key={b.id}>
                        <td className="px-4 py-2.5 text-xs font-semibold">{b.branch.name}</td>
                        <td className="px-4 py-2.5">{b.product.name}</td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                          {Number(b.quantityOnHand).toFixed(2)} {b.product.unit}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                          {formatCurrency(b.totalValue, currency)}
                        </td>
                        <td className="px-4 py-2.5">
                          {b.isLowStock ? (
                            <Badge variant="warning">
                              <AlertTriangle className="mr-1 h-3 w-3" /> Low Stock
                            </Badge>
                          ) : (
                            <Badge variant="success">OK</Badge>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        )}

        {tab === 'transfers' && (
          <div className="grid gap-6 lg:grid-cols-2">
            {canAdjust && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Boxes className="h-4 w-4 text-everwise-teal" />
                    Stock Adjustment
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <select value={adjBranchId} onChange={(e) => setAdjBranchId(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                      {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                    <select value={adjProductId} onChange={(e) => setAdjProductId(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                      {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <select value={adjType} onChange={(e) => setAdjType(e.target.value as typeof adjType)} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                      <option value="OPENING">Opening Stock</option>
                      <option value="COUNT_GAIN">Count Gain</option>
                      <option value="COUNT_LOSS">Count Loss</option>
                      <option value="DAMAGED">Damaged</option>
                    </select>
                    <input placeholder="Qty" value={adjQty} onChange={(e) => setAdjQty(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark" />
                    {(adjType === 'OPENING' || adjType === 'COUNT_GAIN') && (
                      <input placeholder="Unit cost" value={adjCost} onChange={(e) => setAdjCost(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark" />
                    )}
                  </div>
                  <input placeholder="Reason" value={adjReason} onChange={(e) => setAdjReason(e.target.value)} className="h-9 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark" />
                  <Button disabled={!adjQty.trim() || adjustMutation.isPending} onClick={() => adjustMutation.mutate()}>
                    Post Adjustment
                  </Button>
                </CardContent>
              </Card>
            )}

            {canTransfer && (
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ArrowLeftRight className="h-4 w-4 text-everwise-teal" />
                    Inter-Branch FIFO Transfer
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <select value={fromBranchId} onChange={(e) => setFromBranchId(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                      {branches.map((b) => <option key={b.id} value={b.id}>From: {b.name}</option>)}
                    </select>
                    <select value={toBranchId} onChange={(e) => setToBranchId(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                      {branches.map((b) => <option key={b.id} value={b.id}>To: {b.name}</option>)}
                    </select>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <select value={trfProductId} onChange={(e) => setTrfProductId(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                      {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                    <input placeholder="Quantity" value={trfQty} onChange={(e) => setTrfQty(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark" />
                  </div>
                  <Button
                    disabled={!trfQty.trim() || fromBranchId === toBranchId || transferMutation.isPending}
                    onClick={() => transferMutation.mutate()}
                  >
                    Transfer Stock
                  </Button>
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
