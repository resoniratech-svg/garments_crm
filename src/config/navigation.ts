import {
  Activity,
  BarChart3,
  Bell,
  Boxes,
  Building2,
  Calendar,
  CalendarOff,
  CheckSquare,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  History,
  KeyRound,
  Layers,
  LayoutDashboard,
  MapPin,
  Package,
  PhoneCall,
  Receipt,
  ScrollText,
  Settings,
  Shield,
  ShieldAlert,
  ShoppingBag,
  SlidersHorizontal,
  Target,
  UserCog,
  UserPlus,
  Users,
} from 'lucide-react';
import { ModuleKey, PlatformModuleKey, TenantModuleKey } from '@/types/erp';

export interface NavItemConfig {
  id: ModuleKey;
  anyOfModules?: ModuleKey[];
  label: string;
  path: string;
  icon: typeof LayoutDashboard;
  phase: number;
  description: string;
}

export interface NavSectionConfig {
  title: string;
  items: NavItemConfig[];
}

export const PLATFORM_NAV_SECTIONS: NavSectionConfig[] = [
  {
    title: 'Platform Overview',
    items: [
      {
        id: 'platform_dashboard' satisfies PlatformModuleKey,
        label: 'Dashboard',
        path: '/platform/dashboard',
        icon: LayoutDashboard,
        phase: 1,
        description: 'Multi-tenant KPIs, subscription health, and platform activity',
      },
      {
        id: 'platform_companies' satisfies PlatformModuleKey,
        label: 'Companies',
        path: '/platform/companies',
        icon: Building2,
        phase: 8,
        description: 'Registered tenant workspaces, status, and suspension controls',
      },
      {
        id: 'platform_onboarding' satisfies PlatformModuleKey,
        label: 'Onboarding',
        path: '/platform/onboarding',
        icon: UserPlus,
        phase: 2,
        description: 'Guided provisioning wizard for new customer tenants',
      },
    ],
  },
  {
    title: 'Billing & Telemetry',
    items: [
      {
        id: 'platform_plans' satisfies PlatformModuleKey,
        label: 'Plans & Features',
        path: '/platform/plans',
        icon: Layers,
        phase: 8,
        description: 'Commercial tier definitions and module entitlement matrices',
      },
      {
        id: 'platform_subscriptions' satisfies PlatformModuleKey,
        label: 'Subscriptions',
        path: '/platform/subscriptions',
        icon: CreditCard,
        phase: 8,
        description: 'Renewals, trials, upgrades, and seat allocations',
      },
      {
        id: 'platform_usage' satisfies PlatformModuleKey,
        label: 'Usage',
        path: '/platform/usage',
        icon: Activity,
        phase: 8,
        description: 'Tenant seat utilization, API throughput, and storage metrics',
      },
    ],
  },
  {
    title: 'Governance & Support',
    items: [
      {
        id: 'platform_admins' satisfies PlatformModuleKey,
        label: 'Platform Admins',
        path: '/platform/admins',
        icon: UserCog,
        phase: 8,
        description: 'Resonira internal platform operators and security roles',
      },
      {
        id: 'platform_support_access' satisfies PlatformModuleKey,
        label: 'Support Access',
        path: '/platform/support-access',
        icon: KeyRound,
        phase: 8,
        description: 'Audited, time-boxed support access request workflow',
      },
      {
        id: 'platform_audit_log' satisfies PlatformModuleKey,
        label: 'Audit Log',
        path: '/platform/audit-log',
        icon: ScrollText,
        phase: 8,
        description: 'Immutable platform-level governance and provisioning trail',
      },
      {
        id: 'platform_settings' satisfies PlatformModuleKey,
        label: 'Platform Settings',
        path: '/platform/settings',
        icon: Settings,
        phase: 8,
        description: 'Global Resonira defaults, security policies, and region config',
      },
    ],
  },
];

export const TENANT_NAV_SECTIONS: NavSectionConfig[] = [
  {
    title: 'Overview',
    items: [
      {
        id: 'dashboard' satisfies TenantModuleKey,
        label: 'Dashboard',
        path: '/dashboard',
        icon: LayoutDashboard,
        phase: 1,
        description: 'Role-specific operational KPIs and authorized insights',
      },
    ],
  },
  {
    title: 'Organization',
    items: [
      { id: 'employees', label: 'Employees', path: '/employees', icon: Users, phase: 2, description: 'Employee directory, onboarding wizard, and profiles' },
      { id: 'roles_permissions', label: 'Roles & Permissions', path: '/roles-permissions', icon: Shield, phase: 2, description: 'Role templates, permission matrix, and access simulator' },
      {
        id: 'branches',
        anyOfModules: ['branches', 'stores', 'warehouses'],
        label: 'Locations',
        path: '/locations',
        icon: MapPin,
        phase: 3,
        description: 'Branches, stores, and warehouses across company hubs',
      },
    ],
  },
  {
    title: 'CRM & Activities',
    items: [
      { id: 'leads', label: 'Leads', path: '/leads', icon: UserPlus, phase: 3, description: 'Lead pipeline, follow-ups due, and customer conversion' },
      { id: 'customers', label: 'Customers', path: '/customers', icon: Building2, phase: 3, description: 'Customer accounts, contacts, and activity timelines' },
      { id: 'calls', label: 'Calls', path: '/calls', icon: PhoneCall, phase: 3, description: 'User-entered call logs, outcomes, and follow-up reminders' },
      { id: 'calendar', label: 'Calendar', path: '/calendar', icon: Calendar, phase: 3, description: 'Meetings, schedules, and linked follow-up tasks' },
      { id: 'tasks', label: 'Tasks', path: '/tasks', icon: CheckSquare, phase: 3, description: 'Task assignment, progress tracking, and overdue alerts' },
      {
        id: 'attendance',
        anyOfModules: ['attendance', 'visits'],
        label: 'Attendance & Field Visits',
        path: '/attendance-visits',
        icon: ClipboardCheck,
        phase: 3,
        description: 'Check-in/out attendance, field visits, and territory overview',
      },
      {
        id: 'leaves',
        label: 'Leave Management',
        path: '/leaves',
        icon: CalendarOff,
        phase: 3,
        description: 'Leave requests, balances, manager approvals, and task rescheduling',
      },
    ],
  },
  {
    title: 'Products & Inventory',
    items: [
      {
        id: 'product_catalogue',
        anyOfModules: ['product_catalogue', 'categories', 'qr_barcode'],
        label: 'Product Catalogue',
        path: '/product-catalogue',
        icon: Package,
        phase: 4,
        description: 'Products, variants, categories, attributes, and QR/barcode labels',
      },
      {
        id: 'inventory',
        anyOfModules: ['inventory', 'stock_movements', 'transfers'],
        label: 'Inventory',
        path: '/inventory',
        icon: Boxes,
        phase: 5,
        description: 'Stock balances, movement ledger, and inter-warehouse transfers',
      },
    ],
  },
  {
    title: 'Sales Management',
    items: [
      { id: 'sales_targets', label: 'Sales Targets', path: '/sales-targets', icon: Target, phase: 4, description: 'Configurable target basis and achievement tracking' },
      { id: 'quotations', label: 'Quotations', path: '/quotations', icon: FileText, phase: 6, description: 'Customer quotes, approval workflow, and conversion' },
      {
        id: 'sales_orders',
        anyOfModules: ['sales_orders', 'dispatch'],
        label: 'Sales Orders',
        path: '/sales-orders',
        icon: ClipboardList,
        phase: 6,
        description: 'Confirmed orders, stock reservation, and dispatch fulfilment',
      },
      {
        id: 'invoices',
        anyOfModules: ['invoices', 'payments'],
        label: 'Invoices & Payments',
        path: '/invoices',
        icon: Receipt,
        phase: 6,
        description: 'Customer invoices, payment collection, and multi-invoice allocation',
      },
      { id: 'customer_ledger', label: 'Customer Ledger', path: '/customer-ledger', icon: FileSpreadsheet, phase: 6, description: 'Running customer balance, credits, and statements' },
    ],
  },
  {
    title: 'Store Operations',
    items: [
      { id: 'pos_billing', label: 'POS / Billing', path: '/pos-billing', icon: ShoppingBag, phase: 7, description: 'Fast counter billing, scan, cart, and receipt preview' },
      {
        id: 'sales_history',
        anyOfModules: ['sales_history', 'returns_exchanges'],
        label: 'Sales History & Returns',
        path: '/sales-history',
        icon: History,
        phase: 7,
        description: 'Counter sales receipts, inspection-gated returns, and credit notes',
      },
      { id: 'daily_closing', label: 'Daily Closing', path: '/daily-closing', icon: FileCheck2, phase: 7, description: 'Shift reconciliation and store cash/card closing' },
    ],
  },
  {
    title: 'Insights',
    items: [
      {
        id: 'reports',
        anyOfModules: ['reports', 'analytics'],
        label: 'Reports & Analytics',
        path: '/reports',
        icon: BarChart3,
        phase: 8,
        description: 'Permission-scoped reports, interactive analytics, and audited exports',
      },
    ],
  },
  {
    title: 'Administration',
    items: [
      { id: 'admin_management', label: 'Admin Management', path: '/admin-management', icon: ShieldAlert, phase: 2, description: 'Company Super Admin control over Company Admin ceilings' },
      { id: 'notifications', label: 'Notifications', path: '/notifications', icon: Bell, phase: 3, description: 'Workspace alerts, pending approvals, and preferences' },
      { id: 'audit_logs', label: 'Audit Logs', path: '/audit-logs', icon: ScrollText, phase: 8, description: 'Read-only tenant security and transaction audit trail' },
      { id: 'company_settings', label: 'Company Settings', path: '/company-settings', icon: SlidersHorizontal, phase: 8, description: 'Branding, tax, currency, numbering, and approval rules' },
      { id: 'subscription', label: 'Subscription', path: '/subscription', icon: CreditCard, phase: 8, description: 'Tenant plan, enabled modules, seat usage, and renewals' },
    ],
  },
];

export const ALL_NAV_ITEMS: NavItemConfig[] = [
  ...PLATFORM_NAV_SECTIONS.flatMap((s) => s.items),
  ...TENANT_NAV_SECTIONS.flatMap((s) => s.items),
];
