import * as React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, FileUp, ScanText } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/features/auth/AuthContext';
import { apiClient, extractApiErrorMessage } from '@/services/apiClient';
import { listBranches } from '@/services/business.service';
import { listFinancialAccounts, listTransactionCategories } from '@/services/finance.service';

interface DocumentItem {
  id: string;
  originalFilename: string;
  mimeType: string;
  ocrStatus: 'PENDING' | 'PROCESSING' | 'EXTRACTED' | 'REVIEWED' | 'POSTED' | 'FAILED';
  linkedTransactionId: string | null;
  branch: { id: string; code: string; name: string };
  extraction: {
    modelVersion: string;
    merchantName: string | null;
    receiptNumber: string | null;
    receiptDate: string | null;
    subtotal: string | null;
    taxAmount: string | null;
    totalAmount: string | null;
    paymentMethodHint: string | null;
    overallConfidence: string;
    fieldConfidences: Record<string, string>;
    mathConsistent: boolean;
    consistencyNote: string | null;
    duplicateCandidateDocumentId: string | null;
  } | null;
}

function confidenceBadge(score?: string) {
  const num = Number(score ?? '0');
  if (num >= 0.8) return <Badge variant="success">{Math.round(num * 100)}%</Badge>;
  if (num > 0) return <Badge variant="warning">{Math.round(num * 100)}% review</Badge>;
  return <Badge variant="neutral">Manual</Badge>;
}

export function DocumentsPage() {
  const { activeBusinessId, activeMembership, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const currency = activeMembership?.business.baseCurrency ?? 'ETB';
  const canPost = hasPermission('documents:post');

  const [selectedFile, setSelectedFile] = React.useState<File | null>(null);
  const [branchId, setBranchId] = React.useState('');
  const [selectedDocId, setSelectedDocId] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Review form state
  const [merchantName, setMerchantName] = React.useState('');
  const [receiptDate, setReceiptDate] = React.useState(() => new Date().toISOString().slice(0, 10));
  const [totalAmount, setTotalAmount] = React.useState('');
  const [taxAmount, setTaxAmount] = React.useState('0');
  const [description, setDescription] = React.useState('');
  const [financialAccountId, setFinancialAccountId] = React.useState('');
  const [categoryId, setCategoryId] = React.useState('');

  const { data: branches = [] } = useQuery({ queryKey: ['branches', activeBusinessId], queryFn: listBranches, enabled: Boolean(activeBusinessId) });
  const { data: accounts = [] } = useQuery({ queryKey: ['financial-accounts', activeBusinessId], queryFn: listFinancialAccounts, enabled: Boolean(activeBusinessId) });
  const { data: categories = [] } = useQuery({ queryKey: ['tx-categories', activeBusinessId], queryFn: listTransactionCategories, enabled: Boolean(activeBusinessId) });
  const { data: docs = [] } = useQuery({
    queryKey: ['documents', activeBusinessId],
    queryFn: async () => (await apiClient.get<DocumentItem[]>('/documents')).data,
    enabled: Boolean(activeBusinessId),
  });

  React.useEffect(() => {
    if (!branchId && branches.length > 0) setBranchId(branches[0].id);
    if (!financialAccountId && accounts.length > 0) setFinancialAccountId(accounts[0].id);
  }, [accounts, branchId, branches, financialAccountId]);

  const selectedDoc = docs.find((d) => d.id === selectedDocId) ?? docs[0] ?? null;

  React.useEffect(() => {
    if (selectedDoc?.extraction) {
      setMerchantName(selectedDoc.extraction.merchantName ?? '');
      setReceiptDate(selectedDoc.extraction.receiptDate ?? new Date().toISOString().slice(0, 10));
      setTotalAmount(selectedDoc.extraction.totalAmount ?? '');
      setTaxAmount(selectedDoc.extraction.taxAmount ?? '0');
      setDescription(
        selectedDoc.extraction.merchantName
          ? `Receipt: ${selectedDoc.extraction.merchantName}`
          : `Expense receipt: ${selectedDoc.originalFilename}`,
      );
    }
  }, [selectedDoc?.id, selectedDoc?.extraction, selectedDoc?.originalFilename]);

  const uploadMutation = useMutation({
    mutationFn: async () => {
      if (!selectedFile) throw new Error('Choose a JPEG, PNG, or PDF file.');
      const form = new FormData();
      form.append('file', selectedFile);
      form.append('branchId', branchId);
      form.append('documentType', 'RECEIPT');
      const res = await apiClient.post<DocumentItem>('/documents/upload', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      return res.data;
    },
    onSuccess: (doc) => {
      setSelectedFile(null);
      setSelectedDocId(doc.id);
      setFeedback({ kind: 'ok', text: `Uploaded "${doc.originalFilename}" and extracted fields. Please review before posting.` });
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  const confirmMutation = useMutation({
    mutationFn: async () => {
      if (!selectedDoc) throw new Error('No document selected');
      const key =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `doc-${Date.now()}`;
      return apiClient.post(
        `/documents/${selectedDoc.id}/confirm`,
        {
          financialAccountId,
          categoryId: categoryId || undefined,
          txDate: receiptDate,
          totalAmount: totalAmount.trim(),
          taxAmount: taxAmount.trim() || '0',
          description: description.trim() || `Receipt: ${selectedDoc.originalFilename}`,
          counterpartyName: merchantName.trim() || undefined,
        },
        { headers: { 'Idempotency-Key': key } },
      );
    },
    onSuccess: () => {
      setFeedback({ kind: 'ok', text: 'Receipt confirmed and posted as a balanced Expense in the General Ledger!' });
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
      void queryClient.invalidateQueries({ queryKey: ['transactions'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-overview'] });
    },
    onError: (err) => setFeedback({ kind: 'err', text: extractApiErrorMessage(err) }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-2xl font-bold">AI Receipt Scanner &amp; Documents</h1>
          <p className="mt-1 text-sm text-everwise-muted">
            Upload JPEG, PNG, or PDF receipts (magic-byte verified, max 10 MB). OCR never auto-posts — human review &amp; confirmation is always required.
          </p>
        </div>

        {feedback && (
          <div className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-sm ${feedback.kind === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
            <span>{feedback.text}</span>
            <button type="button" className="text-xs underline" onClick={() => setFeedback(null)}>Dismiss</button>
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileUp className="h-4 w-4 text-everwise-teal" />
              Upload Receipt / Supplier Invoice
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="h-9 rounded-lg border border-everwise-border bg-white px-2.5 text-sm dark:border-[#233856] dark:bg-navy-dark">
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              className="text-xs"
            />
            <Button disabled={!selectedFile || !branchId || uploadMutation.isPending} onClick={() => uploadMutation.mutate()}>
              <ScanText className="mr-1.5 h-4 w-4" />
              {uploadMutation.isPending ? 'Scanning...' : 'Upload & Extract'}
            </Button>
          </CardContent>
        </Card>

        <div className="grid gap-6 lg:grid-cols-3">
          <Card>
            <CardHeader><CardTitle className="text-sm">Uploaded Queue ({docs.length})</CardTitle></CardHeader>
            <CardContent className="space-y-2">
              {docs.length === 0 ? (
                <p className="text-xs text-everwise-muted">No documents uploaded yet.</p>
              ) : (
                docs.map((doc) => (
                  <button
                    key={doc.id}
                    type="button"
                    onClick={() => setSelectedDocId(doc.id)}
                    className={`w-full rounded-lg border p-3 text-left text-xs transition ${
                      selectedDoc?.id === doc.id
                        ? 'border-everwise-teal bg-everwise-teal/5'
                        : 'border-everwise-border dark:border-[#233856]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-semibold">{doc.originalFilename}</span>
                      <Badge variant={doc.ocrStatus === 'POSTED' ? 'success' : 'warning'}>{doc.ocrStatus}</Badge>
                    </div>
                    {doc.extraction?.duplicateCandidateDocumentId && (
                      <p className="mt-1 flex items-center gap-1 text-amber-700">
                        <AlertTriangle className="h-3 w-3" /> Potential duplicate detected
                      </p>
                    )}
                  </button>
                ))
              )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center justify-between text-sm">
                <span>Review &amp; Confirm Extraction</span>
                {selectedDoc?.extraction && (
                  <Badge variant={selectedDoc.extraction.mathConsistent ? 'success' : 'warning'}>
                    {selectedDoc.extraction.mathConsistent ? (
                      <span className="flex items-center gap-1"><CheckCircle2 className="h-3 w-3" /> Math OK</span>
                    ) : (
                      <span className="flex items-center gap-1"><AlertTriangle className="h-3 w-3" /> Review Required</span>
                    )}
                  </Badge>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {!selectedDoc ? (
                <p className="text-sm text-everwise-muted">Upload or select a receipt to review extracted fields.</p>
              ) : (
                <>
                  {selectedDoc.extraction?.duplicateCandidateDocumentId && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800">
                      A matching receipt (same binary hash or date/total) already exists in this business. Confirm only if this is a separate transaction.
                    </div>
                  )}
                  {selectedDoc.extraction?.consistencyNote && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 text-xs text-amber-800">
                      {selectedDoc.extraction.consistencyNote}
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="font-medium text-everwise-muted">Merchant</span>
                        {confidenceBadge(selectedDoc.extraction?.fieldConfidences?.merchantName)}
                      </div>
                      <input value={merchantName} onChange={(e) => setMerchantName(e.target.value)} className="h-9 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark" />
                    </div>
                    <div>
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="font-medium text-everwise-muted">Date</span>
                        {confidenceBadge(selectedDoc.extraction?.fieldConfidences?.receiptDate)}
                      </div>
                      <input type="date" value={receiptDate} onChange={(e) => setReceiptDate(e.target.value)} className="h-9 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark" />
                    </div>
                    <div>
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="font-medium text-everwise-muted">Total Amount ({currency})</span>
                        {confidenceBadge(selectedDoc.extraction?.fieldConfidences?.totalAmount)}
                      </div>
                      <input value={totalAmount} onChange={(e) => setTotalAmount(e.target.value)} placeholder="0.00" className="h-9 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark" />
                    </div>
                    <div>
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <span className="font-medium text-everwise-muted">Tax / VAT ({currency})</span>
                        {confidenceBadge(selectedDoc.extraction?.fieldConfidences?.taxAmount)}
                      </div>
                      <input value={taxAmount} onChange={(e) => setTaxAmount(e.target.value)} className="h-9 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm tabular-nums dark:border-[#233856] dark:bg-navy-dark" />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-everwise-muted">Charge Account</label>
                      <select value={financialAccountId} onChange={(e) => setFinancialAccountId(e.target.value)} className="h-9 w-full rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                        {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-everwise-muted">Expense Category</label>
                      <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="h-9 w-full rounded-lg border border-everwise-border bg-white px-2 text-sm dark:border-[#233856] dark:bg-navy-dark">
                        <option value="">Default Expense Account</option>
                        {categories.filter((c) => c.kind === 'EXPENSE').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </div>
                  </div>

                  <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Expense description" className="h-9 w-full rounded-lg border border-everwise-border bg-white px-3 text-sm dark:border-[#233856] dark:bg-navy-dark" />

                  {selectedDoc.ocrStatus !== 'POSTED' && canPost && (
                    <Button
                      disabled={!totalAmount.trim() || !financialAccountId || confirmMutation.isPending}
                      onClick={() => confirmMutation.mutate()}
                    >
                      Confirm &amp; Post Expense to GL
                    </Button>
                  )}
                  {selectedDoc.ocrStatus === 'POSTED' && (
                    <Badge variant="success">Posted to General Ledger</Badge>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </AppShell>
  );
}
