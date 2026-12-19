import { apiClient } from './apiClient';
import type {
  CustomerItem,
  InventoryBalanceItem,
  InvoiceAgingResponse,
  ProductItem,
  PurchaseItemRow,
  SaleItemRow,
  SupplierItem,
} from '@/types/commerce.types';

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `everwise-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

// Products & Inventory
export async function listProducts(search?: string): Promise<ProductItem[]> {
  const res = await apiClient.get<ProductItem[]>('/products', { params: { search } });
  return res.data;
}

export async function createProduct(input: {
  name: string;
  sku: string;
  unit?: string;
  defaultPurchaseCost?: string;
  sellingPrice: string;
  minStockLevel?: string;
}) {
  const res = await apiClient.post('/products', input);
  return res.data;
}

export interface ProductCsvImportResponse {
  dryRun: boolean;
  validCount: number;
  errorCount: number;
  importedCount: number;
  preview: Array<{ rowNumber?: number; sku: string; name: string; sellingPrice?: string }>;
  errors: Array<{ rowNumber: number; sku?: string; message: string }>;
}

export async function importProductsCsv(input: {
  csvText: string;
  dryRun: boolean;
}): Promise<ProductCsvImportResponse> {
  const res = await apiClient.post<ProductCsvImportResponse>('/products/import', input);
  return res.data;
}

export async function listInventoryBalances(branchId?: string): Promise<InventoryBalanceItem[]> {
  const res = await apiClient.get<InventoryBalanceItem[]>('/inventory/balances', {
    params: { branchId },
  });
  return res.data;
}

export async function adjustInventoryStock(input: {
  branchId: string;
  productId: string;
  adjustmentType: 'COUNT_GAIN' | 'COUNT_LOSS' | 'DAMAGED' | 'EXPIRED' | 'OPENING';
  quantity: string;
  unitCost?: string;
  reason: string;
}) {
  const res = await apiClient.post('/inventory/adjustments', input, {
    headers: { 'Idempotency-Key': makeIdempotencyKey() },
  });
  return res.data;
}

export async function createStockTransfer(input: {
  fromBranchId: string;
  toBranchId: string;
  transferDate: string;
  notes?: string;
  items: Array<{ productId: string; quantity: string }>;
}) {
  const res = await apiClient.post('/inventory/transfers', input, {
    headers: { 'Idempotency-Key': makeIdempotencyKey() },
  });
  return res.data;
}

// Sales & Purchases
export async function listSales(branchId?: string): Promise<SaleItemRow[]> {
  const res = await apiClient.get<SaleItemRow[]>('/sales', { params: { branchId } });
  return res.data;
}

export async function createSale(input: {
  branchId: string;
  saleDate: string;
  customerId?: string;
  paymentType: 'CASH' | 'CREDIT' | 'MIXED';
  financialAccountId?: string;
  paidAmount?: string;
  items: Array<{ productId: string; quantity: string; unitPrice?: string; taxRatePercent?: string }>;
}) {
  const res = await apiClient.post('/sales', input, {
    headers: { 'Idempotency-Key': makeIdempotencyKey() },
  });
  return res.data;
}

export async function listPurchases(branchId?: string): Promise<PurchaseItemRow[]> {
  const res = await apiClient.get<PurchaseItemRow[]>('/purchases', { params: { branchId } });
  return res.data;
}

export async function createPurchase(input: {
  branchId: string;
  purchaseDate: string;
  supplierId?: string;
  paymentType: 'CASH' | 'CREDIT' | 'MIXED';
  financialAccountId?: string;
  paidAmount?: string;
  items: Array<{ productId: string; quantity: string; unitCost: string; taxRatePercent?: string }>;
}) {
  const res = await apiClient.post('/purchases', input, {
    headers: { 'Idempotency-Key': makeIdempotencyKey() },
  });
  return res.data;
}

// Customers, Suppliers & AR/AP Aging
export async function listCustomers(): Promise<CustomerItem[]> {
  const res = await apiClient.get<CustomerItem[]>('/customers');
  return res.data;
}

export async function createCustomer(input: {
  code: string;
  name: string;
  phone?: string;
  creditLimit?: string;
  paymentTermsDays?: number;
}) {
  const res = await apiClient.post('/customers', input);
  return res.data;
}

export async function listSuppliers(): Promise<SupplierItem[]> {
  const res = await apiClient.get<SupplierItem[]>('/suppliers');
  return res.data;
}

export async function createSupplier(input: {
  code: string;
  name: string;
  phone?: string;
  paymentTermsDays?: number;
}) {
  const res = await apiClient.post('/suppliers', input);
  return res.data;
}

export async function getInvoiceAging(
  invoiceType: 'RECEIVABLE' | 'PAYABLE',
  branchId?: string,
): Promise<InvoiceAgingResponse> {
  const res = await apiClient.get<InvoiceAgingResponse>('/invoices/aging', {
    params: { invoiceType, branchId },
  });
  return res.data;
}

export async function recordCustomerPayment(
  customerId: string,
  input: {
    branchId: string;
    invoiceId?: string;
    paymentDate: string;
    amount: string;
    financialAccountId: string;
  },
) {
  const res = await apiClient.post(`/customers/${customerId}/payments`, input, {
    headers: { 'Idempotency-Key': makeIdempotencyKey() },
  });
  return res.data;
}

export async function recordSupplierPayment(
  supplierId: string,
  input: {
    branchId: string;
    invoiceId?: string;
    paymentDate: string;
    amount: string;
    financialAccountId: string;
  },
) {
  const res = await apiClient.post(`/suppliers/${supplierId}/payments`, input, {
    headers: { 'Idempotency-Key': makeIdempotencyKey() },
  });
  return res.data;
}
