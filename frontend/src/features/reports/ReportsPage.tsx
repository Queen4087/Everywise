import * as React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { formatCurrency } from '@/lib/format';
import { extractApiErrorMessage } from '@/services/apiClient';
import {
  downloadReportExport,
  getBalanceSheet,
  getCashFlowStatement,
  getExpenseReport,
  getIncomeStatement,
  getTaxSummary,
} from '@/services/finance.service';

type ReportTab = 'INCOME_STATEMENT' | 'BALANCE_SHEET' | 'CASH_FLOW' | 'EXPENSES' | 'TAX_SUMMARY';

const TABS: Array<{ key: ReportTab; label: string }> = [
  { key: 'INCOME_STATEMENT', label: 'Income Statement' },
  { key: 'BALANCE_SHEET', label: 'Balance Sheet' },
  { key: 'CASH_FLOW', label: 'Cash Flow' },
  { key: 'EXPENSES', label: 'Expenses' },
  { key: 'TAX_SUMMARY', label: 'Tax Summary' },
];

export function ReportsPage() {
  const { activeBusinessId, activeBranchId, activeMembership, hasPermission } = useAuth();
  const currency = activeMembership?.business.baseCurrency ?? 'ETB';
  const canExport = hasPermission('reports:export');
  const branchParam = activeBranchId !== 'ALL' ? activeBranchId : undefined;

  const [tab, setTab] = React.useState<ReportTab>('INCOME_STATEMENT');
  const [startDate, setStartDate] = React.useState('');
  const [endDate, setEndDate] = React.useState('');
  const [exportErr, setExportErr] = React.useState<string | null>(null);
  const [exporting, setExporting] = React.useState<string | null>(null);

  const rangeParams = {
    branchId: branchParam,
    startDate: startDate || undefined,
    endDate: endDate || undefined,
  };

  const { data: incomeStmt } = useQuery({
    queryKey: ['report-is', activeBusinessId, branchParam, startDate, endDate],
    queryFn: () => getIncomeStatement(rangeParams),
    enabled: Boolean(activeBusinessId) && tab === 'INCOME_STATEMENT',
  });
  const { data: balanceSheet } = useQuery({
    queryKey: ['report-bs', activeBusinessId, branchParam, endDate],
    queryFn: () => getBalanceSheet({ branchId: branchParam, asOfDate: endDate || undefined }),
    enabled: Boolean(activeBusinessId) && tab === 'BALANCE_SHEET',
  });
  const { data: cashFlow } = useQuery({
    queryKey: ['report-cf', activeBusinessId, branchParam, startDate, endDate],
    queryFn: () => getCashFlowStatement(rangeParams),
    enabled: Boolean(activeBusinessId) && tab === 'CASH_FLOW',
  });
  const { data: expenses } = useQuery({
    queryKey: ['report-exp', activeBusinessId, branchParam, startDate, endDate],
    queryFn: () => getExpenseReport(rangeParams),
    enabled: Boolean(activeBusinessId) && tab === 'EXPENSES',
  });
  const { data: tax } = useQuery({
    queryKey: ['report-tax', activeBusinessId, branchParam, startDate, endDate],
    queryFn: () => getTaxSummary(rangeParams),
    enabled: Boolean(activeBusinessId) && tab === 'TAX_SUMMARY',
  });

  const handleExport = async (format: 'CSV' | 'XLSX' | 'PDF') => {
    setExportErr(null);
    setExporting(format);
    try {
      await downloadReportExport({
        reportType: tab,
        format,
        ...rangeParams,
      });
    } catch (err) {
      setExportErr(extractApiErrorMessage(err, 'Export failed.'));
    } finally {
      setExporting(null);
    }
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold">Financial Statements &amp; Reports</h1>
            <p className="mt-1 text-sm text-everwise-muted">
              Generated directly from posted double-entry journal lines. Export cleanly to PDF, Excel, or CSV.
            </p>
          </div>
          {canExport && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={exporting !== null}
                onClick={() => void handleExport('CSV')}
              >
                <Download className="mr-1.5 h-3.5 w-3.5" />
                {exporting === 'CSV' ? 'Exporting...' : 'CSV'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={exporting !== null}
                onClick={() => void handleExport('XLSX')}
              >
                <FileSpreadsheet className="mr-1.5 h-3.5 w-3.5" />
                {exporting === 'XLSX' ? 'Exporting...' : 'Excel (.xlsx)'}
              </Button>
              <Button
                size="sm"
                disabled={exporting !== null}
                onClick={() => void handleExport('PDF')}
              >
                <FileText className="mr-1.5 h-3.5 w-3.5" />
                {exporting === 'PDF' ? 'Exporting...' : 'PDF'}
              </Button>
            </div>
          )}
        </div>

        {exportErr && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
            {exportErr}
          </div>
        )}

        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-everwise-border pb-3 dark:border-[#233856]">
          <div className="flex flex-wrap gap-1.5">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                  tab === t.key
                    ? 'bg-navy-deep text-everwise-teal'
                    : 'text-everwise-muted hover:bg-white hover:text-everwise-text dark:hover:bg-navy-dark'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="date"
              aria-label="Report start date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="h-9 rounded-lg border border-everwise-border bg-white px-2.5 text-xs dark:border-[#233856] dark:bg-navy-dark"
            />
            <input
              type="date"
              aria-label="Report end date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="h-9 rounded-lg border border-everwise-border bg-white px-2.5 text-xs dark:border-[#233856] dark:bg-navy-dark"
            />
          </div>
        </div>

        {tab === 'INCOME_STATEMENT' && incomeStmt && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Income Statement (Profit &amp; Loss)</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm tabular-nums">
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase text-everwise-muted">Revenue</p>
                {incomeStmt.revenueLines.map((l) => (
                  <div key={l.code} className="flex justify-between">
                    <span>{l.code} — {l.name}</span>
                    <span className="font-mono">{formatCurrency(l.amount, currency)}</span>
                  </div>
                ))}
                <div className="flex justify-between border-t border-everwise-border pt-1 font-semibold dark:border-[#233856]">
                  <span>Net Revenue</span>
                  <span className="font-mono">{formatCurrency(incomeStmt.totals.netRevenue, currency)}</span>
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase text-everwise-muted">Cost of Goods Sold</p>
                {incomeStmt.cogsLines.map((l) => (
                  <div key={l.code} className="flex justify-between">
                    <span>{l.code} — {l.name}</span>
                    <span className="font-mono">{formatCurrency(l.amount, currency)}</span>
                  </div>
                ))}
                <div className="flex justify-between border-t border-everwise-border pt-1 font-semibold dark:border-[#233856]">
                  <span>
                    Gross Profit{' '}
                    {incomeStmt.totals.grossMarginPercent ? `(${incomeStmt.totals.grossMarginPercent}%)` : ''}
                  </span>
                  <span className="font-mono">{formatCurrency(incomeStmt.totals.grossProfit, currency)}</span>
                </div>
              </div>

              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase text-everwise-muted">Operating Expenses</p>
                {incomeStmt.operatingExpenseLines.map((l) => (
                  <div key={l.code} className="flex justify-between">
                    <span>{l.code} — {l.name}</span>
                    <span className="font-mono">{formatCurrency(l.amount, currency)}</span>
                  </div>
                ))}
                {incomeStmt.otherExpenseLines.map((l) => (
                  <div key={l.code} className="flex justify-between">
                    <span>{l.code} — {l.name}</span>
                    <span className="font-mono">{formatCurrency(l.amount, currency)}</span>
                  </div>
                ))}
              </div>

              <div className="flex justify-between rounded-lg bg-slate-50 px-3 py-2.5 text-base font-bold dark:bg-navy-dark">
                <span>
                  Net Profit{' '}
                  {incomeStmt.totals.netMarginPercent ? `(${incomeStmt.totals.netMarginPercent}%)` : ''}
                </span>
                <span className="font-mono">{formatCurrency(incomeStmt.totals.netProfit, currency)}</span>
              </div>
            </CardContent>
          </Card>
        )}

        {tab === 'BALANCE_SHEET' && balanceSheet && (
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-base">Balance Sheet</CardTitle>
              <Badge variant={balanceSheet.totals.isBalanced ? 'success' : 'error'}>
                {balanceSheet.totals.isBalanced ? 'Assets = L + E (Balanced)' : `Diff: ${balanceSheet.totals.difference}`}
              </Badge>
            </CardHeader>
            <CardContent className="grid gap-6 text-sm tabular-nums md:grid-cols-2">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase text-everwise-muted">Assets</p>
                {balanceSheet.assets.map((l) => (
                  <div key={l.code} className="flex justify-between">
                    <span>{l.code} — {l.name}</span>
                    <span className="font-mono">{formatCurrency(l.amount, currency)}</span>
                  </div>
                ))}
                <div className="flex justify-between border-t border-everwise-border pt-2 font-bold dark:border-[#233856]">
                  <span>Total Assets</span>
                  <span className="font-mono">{formatCurrency(balanceSheet.totals.totalAssets, currency)}</span>
                </div>
              </div>

              <div className="space-y-3">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase text-everwise-muted">Liabilities</p>
                  {balanceSheet.liabilities.map((l) => (
                    <div key={l.code} className="flex justify-between">
                      <span>{l.code} — {l.name}</span>
                      <span className="font-mono">{formatCurrency(l.amount, currency)}</span>
                    </div>
                  ))}
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold uppercase text-everwise-muted">Equity</p>
                  {balanceSheet.equity.map((l) => (
                    <div key={l.code} className="flex justify-between">
                      <span>{l.code} — {l.name}</span>
                      <span className="font-mono">{formatCurrency(l.amount, currency)}</span>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between border-t border-everwise-border pt-2 font-bold dark:border-[#233856]">
                  <span>Total Liabilities &amp; Equity</span>
                  <span className="font-mono">
                    {formatCurrency(balanceSheet.totals.totalLiabilitiesAndEquity, currency)}
                  </span>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {tab === 'CASH_FLOW' && cashFlow && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Cash Flow Statement</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm tabular-nums">
              <div className="flex justify-between font-medium">
                <span>Opening Cash &amp; Equivalents</span>
                <span className="font-mono">{formatCurrency(cashFlow.openingCash, currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-everwise-muted">Net Cash from Operating Activities</span>
                <span className="font-mono">{formatCurrency(cashFlow.operatingActivities.netCash, currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-everwise-muted">Net Cash from Investing Activities</span>
                <span className="font-mono">{formatCurrency(cashFlow.investingActivities.netCash, currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-everwise-muted">Net Cash from Financing Activities</span>
                <span className="font-mono">{formatCurrency(cashFlow.financingActivities.netCash, currency)}</span>
              </div>
              <div className="flex justify-between border-t border-everwise-border pt-2 text-base font-bold dark:border-[#233856]">
                <span>Closing Cash &amp; Equivalents</span>
                <span className="font-mono">{formatCurrency(cashFlow.closingCash, currency)}</span>
              </div>
            </CardContent>
          </Card>
        )}

        {tab === 'EXPENSES' && expenses && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Expense Breakdown ({formatCurrency(expenses.totalExpenses, currency)})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm tabular-nums">
              {expenses.items.map((item) => (
                <div key={item.code} className="flex justify-between border-b border-everwise-border/60 pb-2 dark:border-[#233856]">
                  <span>{item.code} — {item.name}</span>
                  <span className="font-mono">
                    {formatCurrency(item.amount, currency)} ({item.sharePercent}%)
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        {tab === 'TAX_SUMMARY' && tax && (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">VAT &amp; Withholding Tax Summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm tabular-nums">
              <div className="flex justify-between">
                <span>Output VAT Payable (2100)</span>
                <span className="font-mono">{formatCurrency(tax.outputVatPayable, currency)}</span>
              </div>
              <div className="flex justify-between">
                <span>Input VAT Receivable (1300)</span>
                <span className="font-mono">{formatCurrency(tax.inputVatReceivable, currency)}</span>
              </div>
              <div className="flex justify-between border-t border-everwise-border pt-2 font-bold dark:border-[#233856]">
                <span>Net VAT Payable / (Refundable)</span>
                <span className="font-mono">{formatCurrency(tax.netVatPayable, currency)}</span>
              </div>
              <div className="flex justify-between pt-2">
                <span className="text-everwise-muted">Withholding Tax Receivable (1310)</span>
                <span className="font-mono">{formatCurrency(tax.withholdingReceivable, currency)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-everwise-muted">Withholding Tax Payable (2110)</span>
                <span className="font-mono">{formatCurrency(tax.withholdingPayable, currency)}</span>
              </div>
              <p className="mt-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                {tax.disclaimer}
              </p>
            </CardContent>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
