# Everwise Brand Guidelines

**Brand Name:** Everwise  
**Product Name:** Everwise AI  
**Tagline:** *Make every business decision smarter.*

---

## 1. Brand Positioning & Personality

Everwise is an intelligent financial management and business decision platform that transforms business records into meaningful financial insights for small and medium-sized businesses (SMEs), starting with the Ethiopian market.

### Brand Personality
- **Intelligent** — Analytical, forward-looking, insight-driven rather than passive bookkeeping.
- **Professional** — Built for financial rigor and accounting accuracy.
- **Trustworthy** — Auditable, transparent, and protective of sensitive business data.
- **Modern & Innovative** — Clean SaaS ergonomics powered by AI receipt intelligence and forecasting.
- **Approachable & Premium** — Complex accounting concepts (profit vs. cash flow, FIFO COGS, margins) explained in plain language.

---

## 2. Logo System

The Everwise mark is a clean geometric abstract **E** formed from a vertical precision spine and three ascending horizontal bars, accented by a circular intelligence node on the middle bar. It communicates structure (double-entry accounting), growth (teal-to-emerald gradient), and clarity (high-contrast Light Mint insight bar).

### Official Brand Assets
All source vector assets live in `branding/` (and will be synced to `frontend/src/assets/branding/` and `frontend/public/` in Phase 1):

| Asset | File | Usage |
|---|---|---|
| Primary Logo | [everwise-logo.svg](file:///C:/Users/HP/Documents/Everwise/branding/everwise-logo.svg) | Default horizontal lockup on white/light surfaces |
| Light-Background Logo | [everwise-logo-light.svg](file:///C:/Users/HP/Documents/Everwise/branding/everwise-logo-light.svg) | Headers, PDF report headers, light emails |
| Dark-Background Logo | [everwise-logo-dark.svg](file:///C:/Users/HP/Documents/Everwise/branding/everwise-logo-dark.svg) | Dark sidebar, dark mode header, dark landing sections |
| App / PWA Icon | [everwise-icon.svg](file:///C:/Users/HP/Documents/Everwise/branding/everwise-icon.svg) | App launcher, mobile PWA icon, compact sidebar |
| Favicon | [favicon.svg](file:///C:/Users/HP/Documents/Everwise/branding/favicon.svg) | Browser tab icon (optimized for 16×16 and 32×32) |

### Clear Space & Sizing Rules
- **Minimum clear space:** Maintain padding around the logo equal to at least `0.5×` the icon height (`32px` on a `64px` mark).
- **Minimum sizes:**
  - Full horizontal lockup: minimum width `120px` (digital) / `32mm` (print/PDF).
  - Standalone icon: minimum `24px × 24px` (use `favicon.svg` below `24px`).
- **Prohibited uses:**
  - Do not replace the geometric mark with text or emoji.
  - Do not stretch, skew, rotate, or add drop-shadows outside the official spec.
  - Do not recolor the mark outside the approved Everwise palette.
  - Never display legacy or third-party placeholder names anywhere in UI, metadata, docs, or templates.

---

## 3. Official Color Palette

### Core Brand & Surface Tokens

| Token Name | Hex | RGB | Usage |
|---|---|---|---|
| **Deep Navy** | `#101D36` | `16, 29, 54` | Primary brand dark surface, sidebar shell, icon background, primary logo wordmark |
| **Dark Navy** | `#14243A` | `20, 36, 58` | Dark theme elevated cards, active dark nav items, dark-mode logo container |
| **Everwise Teal** | `#12BFA5` | `18, 191, 165` | Primary brand accent, primary CTAs, active indicators, AI highlights |
| **Emerald** | `#16A875` | `22, 168, 117` | Positive financial trends, profit indicators, posted/verified badges |
| **Light Mint** | `#E6FFF6` | `230, 255, 246` | Soft positive pill backgrounds, AI insight callouts, subtle highlights |
| **Background** | `#F5F7FA` | `245, 247, 250` | Default light-mode application canvas |
| **White** | `#FFFFFF` | `255, 255, 255` | Cards, modals, tables, light-mode elevated surfaces |
| **Primary Text** | `#172033` | `23, 32, 51` | Headings, primary financial figures, table values |
| **Secondary Text** | `#64748B` | `100, 116, 139` | Captions, metadata, axis labels, muted descriptions |
| **Border** | `#E2E8F0` | `226, 232, 240` | Card borders, table dividers, input outlines |
| **Warning** | `#F59E0B` | `245, 158, 11` | Low stock alerts, medium OCR confidence, pending approvals |
| **Error** | `#EF4444` | `239, 68, 68` | Overdue invoices, negative cash variance, validation errors, unbalanced alerts |

### Accessibility Contrast Guidance
- `#172033` on `#FFFFFF` and `#F5F7FA` exceeds WCAG AAA (`>12:1`).
- Use `#0E9B86` or `#101D36` text on `#E6FFF6` surfaces rather than raw `#12BFA5` text on white for small body text so WCAG AA (`4.5:1`) is consistently met.
- For buttons with `#12BFA5` fill, prefer `#101D36` bold text or darkened `#0D9480` fill with `#FFFFFF` text for body-size labels to guarantee contrast compliance.

---

## 4. Typography

| Role | Font Family | Weights | Usage |
|---|---|---|---|
| **Primary (Display & Headings)** | `Plus Jakarta Sans` | `600`, `700`, `800` | Page titles, KPI figures, section headers, marketing & onboarding headings |
| **Secondary (UI & Body)** | `Inter` | `400`, `500`, `600` | Tables, forms, body text, navigation, tooltips, reports |
| **Numeric Tabular Rule** | `Plus Jakarta Sans` / `Inter` with `font-variant-numeric: tabular-nums` | `500`, `600`, `700` | **Mandatory** for all currency amounts, ledger columns, quantities, and percentages |

### Localization Script Support
- **English:** Plus Jakarta Sans + Inter.
- **Amharic (Ge'ez script):** Fallback stack `'Noto Sans Ethiopic', 'Abyssinica SIL', sans-serif`.
- **Afaan Oromo (Latin Qubee):** Full diacritic/Unicode UTF-8 coverage via Plus Jakarta Sans and Inter.

---

## 5. Spacing, Elevation & UI Standards

- **Spacing Scale:** `4px` base grid (`4, 8, 12, 16, 20, 24, 32, 48px`).
- **Border Radius:** `8px` inputs/buttons, `12px` cards/panels, `16px` modals/drawers.
- **Shadows:** Subtle `0 1px 3px rgba(16, 29, 54, 0.06)` for cards; `0 10px 25px rgba(16, 29, 54, 0.10)` for popovers/modals.
- **Motion:** Purposeful, subtle transitions (`150ms–200ms cubic-bezier(0.16, 1, 0.3, 1)`), respecting `prefers-reduced-motion`.

---

## 6. Brand Consistency Checklist

Everwise branding (`Everwise`, `Everwise AI`, official SVG marks, and color tokens) must be used consistently across:
1. Browser `<title>`, PWA `manifest.json`, and `favicon.svg`.
2. Auth screens (Login, Register, Password Reset, Invitations).
3. Main application shell (Sidebar, Topbar, Settings, Error pages).
4. Everwise AI Assistant header, badges, and insight cards.
5. Exported PDF Financial Statements, Customer/Supplier Statements, and CSV/Excel metadata.
6. Transactional email templates and in-app notification headers.
7. All technical and user-facing documentation.
