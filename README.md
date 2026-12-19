# Resonira ERP — Multi-Tenant White-Label SaaS Prototype

A frontend-only, clickable enterprise UI prototype for **Resonira ERP** by **Resonira Technologies**.

## Current Build Status: Phase 8 (Complete Prototype — Reports, Governance & Platform Administration)

All 8 phases are implemented in shared, tenant-isolated state:
- **Phase 1 — SaaS Foundation**: Resonira Platform Console vs. tenant-branded Company Workspaces (`Company Alpha`, `Company Beta`, `Company Gamma`), live tenant switching, demo access panel, and role-based dashboards.
- **Phase 2 — Administration & Permission Delegation**: Guided tenant onboarding wizard, Company Super Admin workspace, Admin Management with grouped delegation toggles, enforced delegation ceilings (visibly locked above Admin limit), employee creation wizard, and interactive access preview simulator.
- **Phase 3 — Employee Operations & CRM**: Departments, teams, branches, stores, warehouses, customer directory & timeline, user-entered call logs, attendance check-in/out with consent notice, field visits, list/board tasks, multi-view calendar, and notifications.
- **Phase 4 — Targets & Catalogue**: Sales targets with configurable basis (confirmed orders, invoiced value, collected payments; quotations excluded by default), categories, products with tenant-configurable optional attributes, variants/SKU, and QR/barcode label preview & scan simulation.
- **Phase 5 — Inventory**: Product/variant/location stock ledger (`on-hand`, `reserved`, `available`, `damaged`), receipts, issues, inter-warehouse transfers (request -> approve -> dispatch -> receive -> confirm), stock counts, reason-coded adjustments, and valuation gated by permission.
- **Phase 6 — Sales & Billing**: Quotations with approval & conversion, direct sales orders with stock reservation, dispatch & partial dispatch, invoices, payment allocation, and running customer ledger statements.
- **Phase 7 — Store Operations**: Counter POS billing with scan & cart, sales history & receipt preview, inspection-gated returns/exchanges (returned stock held non-sellable until inspected and accepted), credit notes, and daily shift closing.
- **Phase 8 — Reports, Governance & Platform Console**: Permission-scoped **Reports** (`/reports`) & **Analytics** (`/analytics`) with audited CSV/PDF exports, read-only **Audit Logs** (`/audit-logs`), full **Company Settings** (`/company-settings`), company-side **Subscription** (`/subscription`), and full **Platform Console** tenant/plan/subscription/usage/admin/audited support-access/audit/settings pages.

## Project Structure

```text
resonira-saas-erp-prototype/
├── index.html
├── package.json
├── tailwind.config.js
└── src/
    ├── components/
    │   ├── branding/Logos.tsx        # Resonira mark & tenant SVG emblems
    │   ├── shell/                    # AppShell, CommandSearchModal, NotificationsDrawer, ToastContainer
    │   └── ui/primitives.tsx         # Reusable design-system primitives
    ├── config/navigation.ts          # Platform & Tenant navigation trees
    ├── data/
    │   ├── platformData.ts           # SaaS control-plane mock telemetry
    │   ├── tenantDatasets.ts         # Strictly isolated per-tenant datasets
    │   ├── tenants.ts                # Tenant configs, themes, currencies, branches
    │   └── users.ts                  # Persona accounts & permission profiles
    ├── hooks/usePermissions.ts       # Centralized permission hook
    ├── pages/
    │   ├── LoginPage.tsx             # Auth screen + One-Click Demo Access Panel
    │   ├── ModulePlaceholderPage.tsx # Route guard & incremental phase preview
    │   ├── platform/PlatformDashboardPage.tsx
    │   └── tenant/TenantDashboardPage.tsx
    ├── services/permissions.ts       # Core RBAC, sensitive-field & ceiling logic
    ├── store/useAppStore.ts          # Zustand state & tenant theming switcher
    └── types/erp.ts                  # Strict TypeScript domain contracts
```

## Demo Accounts

Use the **Demo Access Panel** on the login page to pick `Company Alpha`, `Company Beta`, or `Company Gamma` and launch any persona in one click:
- **Platform Super Admin** (`platform.admin` / workspace `PLATFORM`)
- **Company Super Admin** (`rohan.k` / `eleanor.v` / `lukas.w`)
- **Company Admin** (`ananya.i` / `david.c` / `katrin.h`)
- **Sales Manager** (`vikram.d` / `claire.s` / `felix.b`)
- **Sales Executive** (`siddharth.n` / `jordan.b` / `tobias.b`)
- **Inventory Manager** (`prakash.j` / `samuel.o` / `hannah.r`)
- **Billing Staff** (`divya.s` / `maya.l` / `sophie.k`)

After signing into any tenant workspace, use the **Demo Tenant Switcher** in the top bar or profile menu to switch live between Company Alpha, Company Beta, and Company Gamma.

## How to Run

```bash
npm install
npm run dev
```

Build check:

```bash
npm run build
```
