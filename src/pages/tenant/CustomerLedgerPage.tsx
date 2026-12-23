import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, FileSpreadsheet, Lock } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { usePermissions } from '@/hooks/usePermissions';
import { formatTenantCurrency } from '@/data/tenants';
import {
  Button,
  Card,
  CardContent,
  EmptyState,
  PageHeader,
  StatCard,
  StatusPill,
} from '@/components/ui/primitives';

export const CustomerLedgerPage: React.FC = () => {
  const navigate = useNavigate();
  const entries = useAppStore((s) => s.tenantLedgerEntries[s.activeTenantId] ?? []);
  const customers = useAppStore((s) => s.tenantCustomers[s.activeTenantId] ?? []);
  const logTenantAudit = useAppStore((s) => s.logTenantAudit);
  const addToast = useAppStore((s) => s.addToast);
  const { tenant, can, canSeeSensitive } = usePermissions();

  const [selectedCustomerId, setSelectedCustomerId] = useState<string>('all');

  const filteredWithRunningBalance = useMemo(() => {
    const base =
      selectedCustomerId === 'all'
        ? entries
        : entries.filter((e) => e.customerId === selectedCustomerId);
    let running = 0;
    return base.map((e) => {
      running += e.debit - e.credit;
      return { ...e, runningBalance: running };
    });
  }, [entries, selectedCustomerId]);

  if (!tenant) return null;

  if (!can('customer_ledger', 'view')) {
    return (
      <div className="space-y-6">
        <PageHeader breadcrumbs={[{ label: tenant.name }, { label: 'Customer Ledger' }]} title="Customer Ledger" badge={<StatusPill tone="locked">Unauthorized</StatusPill>} />
        <Card><CardContent className="p-6"><EmptyState icon={<Lock className="w-6 h-6 text-rose-500" />} title="Customer Ledger Restricted" description="Your role does not permit viewing financial customer ledgers." action={<Button size="sm" onClick={() => navigate('/dashboard')}>Back to Dashboard</Button>} /></CardContent></Card>
      </div>
    );
  }

  const fmt = (n: number) => formatTenantCurrency(tenant, n);
  const canExport = can('customer_ledger', 'export') && canSeeSensitive('financialExports');

  const totalDebit = filteredWithRunningBalance.reduce((s, e) => s + e.debit, 0);
  const totalCredit = filteredWithRunningBalance.reduce((s, e) => s + e.credit, 0);
  const netBalance = totalDebit - totalCredit;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: tenant.name, to: '/dashboard' }, { label: 'Sales & Transactions' }, { label: 'Customer Ledger' }]}
        title="Customer Ledger & Running Balance"
        description="Chronological statement of posted invoices, payments, credits, and adjustments."
        onNavigate={(to) => navigate(to)}
        actions={
          canExport && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                logTenantAudit({
                  action: 'Exported Customer Ledger Statement',
                  module: 'Customer Ledger',
                  recordRef: selectedCustomerId === 'all' ? 'ALL-ACCOUNTS' : selectedCustomerId,
                  outcome: 'Exported',
                  changeSummary: `Exported ${filteredWithRunningBalance.length} ledger rows.`,
                });
                addToast({
                  title: 'Ledger statement exported',
                  description: `Exported ${filteredWithRunningBalance.length} ledger rows and logged to Audit Logs.`,
                  tone: 'success',
                });
              }}
            >
              <Download className="w-3.5 h-3.5" /> Export Statement
            </Button>
          )
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Total Billed (Debit)" value={fmt(totalDebit)} icon={<FileSpreadsheet className="w-4 h-4" />} />
        <StatCard label="Total Settled (Credit)" value={fmt(totalCredit)} deltaTone="positive" icon={<FileSpreadsheet className="w-4 h-4" />} />
        <StatCard
          label="Net Closing Balance"
          value={fmt(netBalance)}
          delta={netBalance === 0 ? 'Settled' : 'Receivable'}
          deltaTone={netBalance === 0 ? 'positive' : 'warning'}
          icon={<FileSpreadsheet className="w-4 h-4" />}
        />
      </div>

      <Card>
        <CardContent className="p-4 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3">
            <label className="text-xs font-semibold text-slate-700">Customer Account:</label>
            <select
              aria-label="Select customer account"
              value={selectedCustomerId}
              onChange={(e) => setSelectedCustomerId(e.target.value)}
              className="h-9 px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-800 font-medium"
            >
              <option value="all">All Customers</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.businessName} ({c.code})</option>
              ))}
            </select>
          </div>
          {!canExport && (
            <StatusPill tone="locked">Financial Export Restricted</StatusPill>
          )}
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        {filteredWithRunningBalance.length === 0 ? (
          <CardContent className="p-6">
            <EmptyState icon={<FileSpreadsheet className="w-6 h-6" />} title="No ledger entries" description="Invoices and payments for this customer will appear here." />
          </CardContent>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/90 text-[12.5px] font-semibold text-slate-700 tracking-[0.01em]">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Customer</th>
                  <th className="py-3 px-4">Type</th>
                  <th className="py-3 px-4">Reference</th>
                  <th className="py-3 px-4">Particulars</th>
                  <th className="py-3 px-4 text-right">Debit</th>
                  <th className="py-3 px-4 text-right">Credit</th>
                  <th className="py-3 px-4 text-right">Running Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredWithRunningBalance.map((e) => (
                  <tr key={e.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-[13px] text-slate-600 whitespace-nowrap">
                      {e.date}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-800 whitespace-nowrap">
                      {e.customerName}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <StatusPill tone={e.type === 'Payment' ? 'success' : 'info'} hideIcon>{e.type}</StatusPill>
                    </td>
                    <td className="py-3 px-4 font-mono text-[13px] text-slate-700 whitespace-nowrap">
                      {e.reference}
                    </td>
                    <td className="py-3 px-4 text-[13px] text-slate-600 max-w-[260px] truncate" title={e.notes}>
                      {e.notes}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium text-slate-900 whitespace-nowrap">
                      {e.debit > 0 ? fmt(e.debit) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-medium text-emerald-700 whitespace-nowrap">
                      {e.credit > 0 ? fmt(e.credit) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {fmt(e.runningBalance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
