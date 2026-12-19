export interface ProductItem {
  id: string;
  name: string;
  sku: string;
  unit: string;
  defaultPurchaseCost: string;
  sellingPrice: string;
  minStockLevel: string;
  trackInventory: boolean;
  isTaxable: boolean;
  status: 'ACTIVE' | 'INACTIVE';
  category: { id: string; name: string } | null;
  totalQuantityOnHand: string;
  totalStockValue: string;
}

export interface InventoryBalanceItem {
  id: string;
  branch: { id: string; code: string; name: string };
  product: { id: string; name: string; sku: string; unit: string; minStockLevel: string; sellingPrice: string };
  quantityOnHand: string;
  totalValue: string;
  isLowStock: boolean;
}

export interface CustomerItem {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
  creditLimit: string;
  paymentTermsDays: number;
  outstandingBalance: string;
  openInvoiceCount: number;
}

export interface SupplierItem {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  email: string | null;
  paymentTermsDays: number;
  outstandingBalance: string;
  openInvoiceCount: number;
}

export interface SaleItemRow {
  id: string;
  saleNumber: string;
  saleDate: string;
  paymentType: 'CASH' | 'CREDIT' | 'MIXED';
  totalAmount: string;
  paidAmount: string;
  totalCogs: string;
  branch: { id: string; code: string; name: string };
  customer: { id: string; name: string } | null;
  journalEntry: { id: string; entryNumber: string } | null;
}

export interface PurchaseItemRow {
  id: string;
  purchaseNumber: string;
  purchaseDate: string;
  paymentType: 'CASH' | 'CREDIT' | 'MIXED';
  totalAmount: string;
  paidAmount: string;
  branch: { id: string; code: string; name: string };
  supplier: { id: string; name: string } | null;
  journalEntry: { id: string; entryNumber: string } | null;
}

export interface InvoiceAgingResponse {
  invoiceType: 'RECEIVABLE' | 'PAYABLE';
  buckets: { '0-30': string; '31-60': string; '61-90': string; '90+': string };
  totalBalanceDue: string;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    partyName: string;
    partyId: string | null;
    issueDate: string;
    dueDate: string;
    totalAmount: string;
    paidAmount: string;
    balanceDue: string;
    bucket: string;
    status: string;
  }>;
}
