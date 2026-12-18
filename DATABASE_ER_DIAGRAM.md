# Database ER Diagram — Everwise

The Everwise schema is organized into five cohesive entity-relationship domains linked by `business_id` and `branch_id`.

---

## 1. Identity, Multi-Tenancy & RBAC

```mermaid
erDiagram
    users ||--o{ user_sessions : has
    users ||--o{ business_members : joins
    businesses ||--o{ branches : owns
    businesses ||--o{ business_members : has
    businesses ||--o{ roles : defines
    businesses ||--o{ invitations : sends
    businesses ||--o{ support_access_grants : authorizes
    roles ||--o{ role_permissions : grants
    permissions ||--o{ role_permissions : mapped_to
    roles ||--o{ business_members : assigned_to
    business_members ||--o{ member_branch_access : scoped_to
    branches ||--o{ member_branch_access : permits
```

---

## 2. Double-Entry Accounting & Cash Flow

```mermaid
erDiagram
    businesses ||--o{ accounts : owns
    businesses ||--o{ accounting_periods : defines
    businesses ||--o{ journal_entries : records
    branches ||--o{ journal_entries : scopes
    accounting_periods ||--o{ journal_entries : contains
    journal_entries ||--|{ journal_entry_lines : contains
    accounts ||--o{ journal_entry_lines : debits_credits
    accounts ||--o{ financial_accounts : linked_gl
    financial_accounts ||--o{ payment_methods : backs
    financial_accounts ||--o{ account_reconciliations : reconciles
    businesses ||--o{ financial_transactions : records
    transaction_categories ||--o{ financial_transactions : classifies
    payment_methods ||--o{ financial_transactions : paid_via
    financial_accounts ||--o{ financial_transactions : affects
    journal_entries ||--o| financial_transactions : posts
```

---

## 3. Inventory, FIFO Costing, Sales, Purchases & Parties

```mermaid
erDiagram
    businesses ||--o{ product_categories : owns
    product_categories ||--o{ products : groups
    products ||--o{ inventory_balances : stocked_in
    branches ||--o{ inventory_balances : holds
    products ||--o{ inventory_cost_layers : fifo_lots
    branches ||--o{ inventory_cost_layers : stores
    products ||--o{ inventory_movements : tracks
    branches ||--o{ stock_transfers : sends_receives
    stock_transfers ||--|{ stock_transfer_items : contains

    customers ||--o{ sales : places
    sales ||--|{ sale_items : includes
    products ||--o{ sale_items : sold_as
    suppliers ||--o{ purchases : fulfills
    purchases ||--|{ purchase_items : includes
    products ||--o{ purchase_items : bought_as

    customers ||--o{ invoices : billed
    suppliers ||--o{ invoices : owes
    invoices ||--o{ customer_payments : settled_by
    invoices ||--o{ supplier_payments : settled_by
```

---

## 4. Documents, OCR & AI / ML Intelligence

```mermaid
erDiagram
    businesses ||--o{ documents : stores
    documents ||--o{ document_extractions : yields
    document_extractions ||--o{ receipt_items : parses
    documents ||--o{ document_processing_logs : logs
    documents ||--o| financial_transactions : attached_to
    documents ||--o| purchases : attached_to

    businesses ||--o{ ai_conversations : owns
    users ||--o{ ai_conversations : starts
    ai_conversations ||--|{ ai_messages : contains
    ai_conversations ||--o{ ai_analysis_logs : invokes_tools

    ai_model_versions ||--o{ forecasts : generates
    ai_model_versions ||--o{ anomaly_alerts : detects
    businesses ||--o{ forecasts : receives
    businesses ||--o{ business_insights : surfaces
    businesses ||--o{ anomaly_alerts : flags
```

---

## 5. Platform Configuration, Notifications & Audit

```mermaid
erDiagram
    businesses ||--|| business_settings : configured_by
    businesses ||--|| subscriptions : billed_under
    businesses ||--o{ tax_configurations : defines
    businesses ||--o{ notifications : emits
    users ||--o{ notifications : receives
    users ||--|| notification_preferences : sets
    businesses ||--o{ audit_logs : records
    businesses ||--o{ idempotency_keys : guards
```
