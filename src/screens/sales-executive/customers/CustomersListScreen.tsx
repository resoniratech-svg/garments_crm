import React, { useMemo, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Building2,
  Check,
  Edit3,
  FileSpreadsheet,
  MapPin,
  Phone,
  PhoneCall,
  Plus,
  Search,
  Smartphone,
  Upload,
} from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { mapStatusToTone, StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { filterByDataScope } from '@/services/permissions';
import { useAuthStore } from '@/store/useAuthStore';
import { useCrmStore } from '@/store/useCrmStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { CustomerRecord, DEFAULT_CUSTOMER_CATEGORIES } from '@/types/erp';
import { getTodayIsoDate } from '@/utils/date';
import {
  generateCustomerCode,
  matchesCustomerSearch,
  resolveBranchLocationDefaults,
} from '@/utils/customer';

interface ImportCandidate {
  id: string;
  businessName: string;
  contactPerson: string;
  phone: string;
  email: string;
  city: string;
  state: string;
  category: string;
  selected: boolean;
  error?: string;
}

const SAMPLE_MOBILE_CONTACTS: Omit<ImportCandidate, 'selected'>[] = [
  {
    id: 'mc-1',
    businessName: 'Deccan Threads & Apparel',
    contactPerson: 'Suresh Menon',
    phone: '+91 98451 22334',
    email: 'buying@deccanthreads.in',
    city: 'Bengaluru',
    state: 'Karnataka',
    category: 'Wholesale',
  },
  {
    id: 'mc-2',
    businessName: 'Silk Route Boutique',
    contactPerson: 'Ananya Rao',
    phone: '+91 99002 55667',
    email: 'ananya@silkrouteboutique.in',
    city: 'Mysuru',
    state: 'Karnataka',
    category: 'Retail Partner',
  },
  {
    id: 'mc-3',
    businessName: 'Malabar Cotton Co.',
    contactPerson: 'Faisal Rahman',
    phone: '+91 98470 88990',
    email: 'orders@malabarcotton.in',
    city: 'Kochi',
    state: 'Kerala',
    category: 'Enterprise',
  },
];

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export const CustomersListScreen: React.FC<{ title?: string }> = ({ title = 'Customers' }) => {
  const router = useRouter();
  const { user, tenant, scopeOf, directReportIds, accent, isManager, can } = usePermissions();
  const addToast = useAuthStore((s) => s.addToast);
  const employees = useAuthStore((s) => s.employees);
  const allCustomers = useCrmStore((s) => s.customers);
  const allLeads = useCrmStore((s) => s.leads);
  const allCalls = useCrmStore((s) => s.calls);
  const allActivities = useCrmStore((s) => s.activities);
  const upsertCustomer = useCrmStore((s) => s.upsertCustomer);

  const [query, setQuery] = useState('');
  const [followUpTab, setFollowUpTab] = useState<'all' | 'due' | 'overdue'>('all');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Active' | 'Inactive'>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [ownerFilter, setOwnerFilter] = useState<string>('All');

  // Import modal state
  const [importOpen, setImportOpen] = useState(false);
  const [importTab, setImportTab] = useState<'csv' | 'mobile'>('mobile');
  const [csvText, setCsvText] = useState(
    'Business Name,Contact Person,Phone,Email,Category,City,State\nApex Apparel Mart,Kiran Kulkarni,+91 98455 77112,kiran@apexapparel.in,Wholesale,Bengaluru,Karnataka'
  );
  const [csvRows, setCsvRows] = useState<ImportCandidate[]>([]);
  const [mobileRows, setMobileRows] = useState<ImportCandidate[]>([]);

  const today = getTodayIsoDate();

  const scoped = useMemo(
    () => filterByDataScope(allCustomers, user, scopeOf('customers'), directReportIds),
    [allCustomers, user, scopeOf, directReportIds]
  );

  const followUpCountsByCustomer = useMemo(() => {
    const map: Record<string, { pending: number; overdue: number }> = {};
    allActivities.forEach((a) => {
      if (a.type !== 'follow_up' || !a.customerId || a.status === 'Completed' || a.status === 'Cancelled') return;
      if (!map[a.customerId]) map[a.customerId] = { pending: 0, overdue: 0 };
      if (a.date && a.date < today) map[a.customerId].overdue += 1;
      else map[a.customerId].pending += 1;
    });
    allCalls.forEach((c) => {
      if (!c.customerId || !c.followUpDate || c.followUpCompleted) return;
      if (!map[c.customerId]) map[c.customerId] = { pending: 0, overdue: 0 };
      if (c.followUpDate < today) map[c.customerId].overdue += 1;
      else map[c.customerId].pending += 1;
    });
    return map;
  }, [allActivities, allCalls, today]);

  const followUpTabCounts = useMemo(() => {
    let due = 0;
    let overdue = 0;
    scoped.forEach((c) => {
      const counts = followUpCountsByCustomer[c.id];
      if (counts) due += 1;
      if (counts?.overdue > 0) overdue += 1;
    });
    return { all: scoped.length, due, overdue };
  }, [scoped, followUpCountsByCustomer]);

  const categories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CUSTOMER_CATEGORIES);
    scoped.forEach((c) => {
      if (c.category) set.add(c.category);
    });
    return ['All', ...Array.from(set)];
  }, [scoped]);

  const ownerOptions = useMemo(
    () => employees.filter((e) => e.id === user?.id || directReportIds.includes(e.id)),
    [employees, user, directReportIds]
  );

  const filtered = useMemo(() => {
    return scoped.filter((c) => {
      if (followUpTab === 'due' && !followUpCountsByCustomer[c.id]) return false;
      if (followUpTab === 'overdue' && !(followUpCountsByCustomer[c.id]?.overdue > 0)) return false;
      if (statusFilter !== 'All' && c.status !== statusFilter) return false;
      if (categoryFilter !== 'All' && c.category !== categoryFilter) return false;
      if (ownerFilter !== 'All' && c.assignedEmployeeId !== ownerFilter) return false;
      return matchesCustomerSearch(c, query);
    });
  }, [scoped, query, followUpTab, statusFilter, categoryFilter, ownerFilter, followUpCountsByCustomer]);

  const canCreate = can('customers', 'create');
  const canEdit = can('customers', 'edit');

  const checkDuplicate = (row: Pick<ImportCandidate, 'phone' | 'email' | 'businessName'>) => {
    const digits = row.phone.replace(/\D/g, '').slice(-10);
    const custHit = allCustomers.find(
      (c) =>
        (digits.length >= 7 && c.phone.replace(/\D/g, '').endsWith(digits)) ||
        (row.email && c.email.toLowerCase() === row.email.toLowerCase()) ||
        c.businessName.toLowerCase() === row.businessName.toLowerCase()
    );
    if (custHit) return `Customer: ${custHit.businessName} (${custHit.code})`;
    const leadHit = allLeads.find(
      (l) =>
        l.status !== 'Converted' &&
        ((digits.length >= 7 && l.mobileNumber.replace(/\D/g, '').endsWith(digits)) ||
          (row.email && (l.email ?? '').toLowerCase() === row.email.toLowerCase()))
    );
    if (leadHit) return `Lead: ${leadHit.leadName} (${leadHit.code})`;
    return undefined;
  };

  const openImport = () => {
    setMobileRows(
      SAMPLE_MOBILE_CONTACTS.map((c) => ({
        ...c,
        selected: !checkDuplicate(c),
      }))
    );
    setImportOpen(true);
  };

  const parseCsvInput = () => {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      setCsvRows([]);
      addToast({ title: 'Paste header + at least one row', tone: 'warning' });
      return;
    }
    const branchDefaults = resolveBranchLocationDefaults(
      tenant?.branches,
      user?.branchId ?? tenant?.branches?.[0]?.id
    );
    const parsed: ImportCandidate[] = lines.slice(1).map((line, idx) => {
      const cols = parseCsvLine(line);
      const businessName = cols[0] ?? '';
      const contactPerson = cols[1] ?? '';
      const phone = cols[2] ?? '';
      const email = cols[3] ?? '';
      const category = cols[4] || 'Retail Partner';
      const city = cols[5] || branchDefaults.city;
      const state = cols[6] || branchDefaults.state;
      const error = !businessName || !contactPerson || !phone ? 'Missing required field' : undefined;
      return {
        id: `csv-${idx}-${Date.now()}`,
        businessName,
        contactPerson,
        phone,
        email,
        category,
        city,
        state,
        selected: !error && !checkDuplicate({ phone, email, businessName }),
        error,
      };
    });
    setCsvRows(parsed);
  };

  const activeImportRows = importTab === 'csv' ? csvRows : mobileRows;
  const setActiveImportRows = importTab === 'csv' ? setCsvRows : setMobileRows;

  const handleConfirmImport = () => {
    const toImport = activeImportRows.filter((r) => r.selected && !r.error);
    if (toImport.length === 0) {
      addToast({ title: 'Select at least one valid contact', tone: 'warning' });
      return;
    }
    const branchDefaults = resolveBranchLocationDefaults(
      tenant?.branches,
      user?.branchId ?? tenant?.branches?.[0]?.id
    );
    const reservedCodes = new Set<string>();
    toImport.forEach((row, i) => {
      const nextCode = generateCustomerCode(
        tenant?.code ?? user?.tenantId,
        allCustomers,
        reservedCodes
      );
      reservedCodes.add(nextCode);
      const newCust: CustomerRecord = {
        id: `c-imp-${Date.now()}-${i}`,
        code: nextCode,
        businessName: row.businessName.trim(),
        contactPerson: row.contactPerson.trim(),
        category: row.category.trim() || 'Retail Partner',
        phone: row.phone.trim(),
        email: row.email.trim(),
        address: '',
        city: row.city.trim() || branchDefaults.city,
        state: row.state.trim() || branchDefaults.state,
        taxId: '',
        assignedEmployeeId: user?.id ?? '',
        assignedEmployeeName: user?.name ?? 'Sales Executive',
        branchId: user?.branchId ?? 'alpha-b1',
        status: 'Active',
        tags: [row.category.trim() || 'Imported', 'Imported'],
        notes: `Imported via ${importTab === 'csv' ? 'CSV' : 'Contacts'} on ${today}`,
        createdAt: today,
      };
      upsertCustomer(newCust, true, user ? { id: user.id, name: user.name } : undefined);
    });
    setImportOpen(false);
    addToast({ title: `Imported ${toImport.length} customer(s)`, tone: 'success' });
  };

  return (
    <View style={styles.root}>
      <AppHeader
        title={title}
        subtitle={isManager ? `${scoped.length} territory accounts` : `${scoped.length} assigned accounts`}
        showBack
        rightAction={
          canCreate ? (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <Button
                label="Import"
                size="sm"
                variant="outline"
                icon={<Upload size={13} color={COLORS.textPrimary} />}
                onPress={openImport}
              />
              <Button
                label="Add"
                size="sm"
                accentColor={accent}
                icon={<Plus size={14} color={COLORS.white} />}
                onPress={() => router.push('/(app)/customers/create')}
              />
            </View>
          ) : undefined
        }
      />

      <ScrollView contentContainerStyle={styles.body}>
        <Input
          placeholder="Search business, contact, code, city, tag..."
          value={query}
          onChangeText={setQuery}
          leftIcon={<Search size={18} color={COLORS.textPlaceholder} />}
        />

        {/* Follow-up Tabs: All / Due / Overdue (matches Web ERP) */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {([
            { key: 'all', label: `All (${followUpTabCounts.all})` },
            { key: 'due', label: `Follow-up Due (${followUpTabCounts.due})` },
            { key: 'overdue', label: `Overdue (${followUpTabCounts.overdue})`, danger: followUpTabCounts.overdue > 0 },
          ] as Array<{ key: 'all' | 'due' | 'overdue'; label: string; danger?: boolean }>).map((t) => {
            const active = followUpTab === t.key;
            return (
              <Pressable
                key={t.key}
                onPress={() => setFollowUpTab(t.key)}
                style={[
                  styles.chip,
                  active && {
                    backgroundColor: t.danger ? COLORS.danger : accent,
                    borderColor: t.danger ? COLORS.danger : accent,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    active ? { color: COLORS.white } : t.danger ? { color: COLORS.dangerFg } : undefined,
                  ]}
                >
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
          {(['All', 'Active', 'Inactive'] as const).map((st) => {
            const active = statusFilter === st;
            return (
              <Pressable
                key={st}
                onPress={() => setStatusFilter(st)}
                style={[
                  styles.smallChip,
                  active && { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary },
                ]}
              >
                <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>
                  {st === 'All' ? 'All Status' : st}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Category filter */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {categories.map((cat) => {
            const active = categoryFilter === cat;
            return (
              <Pressable
                key={cat}
                onPress={() => setCategoryFilter(cat)}
                style={[
                  styles.smallChip,
                  active && { backgroundColor: COLORS.textPrimary, borderColor: COLORS.textPrimary },
                ]}
              >
                <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>{cat}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Manager owner filter */}
        {isManager && ownerOptions.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            <Pressable
              onPress={() => setOwnerFilter('All')}
              style={[
                styles.smallChip,
                ownerFilter === 'All' && { backgroundColor: accent, borderColor: accent },
              ]}
            >
              <Text style={[styles.smallChipText, ownerFilter === 'All' && { color: COLORS.white }]}>
                All Owners
              </Text>
            </Pressable>
            {ownerOptions.map((emp) => {
              const active = ownerFilter === emp.id;
              return (
                <Pressable
                  key={emp.id}
                  onPress={() => setOwnerFilter(emp.id)}
                  style={[styles.smallChip, active && { backgroundColor: accent, borderColor: accent }]}
                >
                  <Text style={[styles.smallChipText, active && { color: COLORS.white }]}>
                    {emp.name.split(' ')[0]}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {filtered.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Building2 size={24} color={COLORS.textMuted} />}
              title="No customers found"
              description="Adjust filters, import contacts, or convert a qualified lead."
            />
          </Card>
        ) : (
          filtered.map((cust) => {
            const fu = followUpCountsByCustomer[cust.id];
            const fuBadge = fu?.overdue ? ' • Overdue F/U' : fu ? ' • Due F/U' : '';
            return (
              <Pressable key={cust.id} onPress={() => router.push(`/(app)/customers/${cust.id}`)}>
                <Card>
                  <View style={styles.topRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.code}>
                        {cust.code} • {cust.category}
                        {fuBadge}
                      </Text>
                      <Text style={styles.name}>{cust.businessName}</Text>
                      <Text style={styles.contact}>
                        {cust.contactPerson}
                        {isManager ? ` • ${cust.assignedEmployeeName}` : ''}
                      </Text>
                    </View>
                    <StatusPill label={cust.status} tone={mapStatusToTone(cust.status)} />
                  </View>

                  <View style={styles.metaRow}>
                    <View style={styles.iconRow}>
                      <Phone size={13} color={COLORS.textMuted} />
                      <Text style={styles.metaText}>{cust.phone}</Text>
                    </View>
                    <View style={styles.iconRow}>
                      <MapPin size={13} color={COLORS.textMuted} />
                      <Text style={styles.metaText}>
                        {cust.city}
                        {cust.state ? `, ${cust.state}` : ''}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.actionsRow}>
                    <Button
                      label="Call"
                      size="sm"
                      variant="outline"
                      icon={<PhoneCall size={13} color={COLORS.textPrimary} />}
                      onPress={() => Linking.openURL(`tel:${cust.phone.replace(/\s+/g, '')}`)}
                    />
                    <Button
                      label="Log Call"
                      size="sm"
                      variant="outline"
                      onPress={() => router.push(`/(app)/calls?customerId=${cust.id}`)}
                    />
                    {canEdit ? (
                      <Button
                        label="Edit"
                        size="sm"
                        variant="outline"
                        icon={<Edit3 size={13} color={COLORS.textPrimary} />}
                        onPress={() => router.push(`/(app)/customers/create?id=${cust.id}`)}
                      />
                    ) : null}
                  </View>
                </Card>
              </Pressable>
            );
          })
        )}
      </ScrollView>

      <BottomSheet visible={importOpen} title="Import Customer Contacts" onClose={() => setImportOpen(false)}>
        <View style={styles.tabRow}>
          <Pressable
            onPress={() => setImportTab('mobile')}
            style={[styles.tabBtn, importTab === 'mobile' && { borderBottomColor: accent, borderBottomWidth: 2 }]}
          >
            <View style={styles.iconRow}>
              <Smartphone size={14} color={importTab === 'mobile' ? accent : COLORS.textMuted} />
              <Text style={[styles.tabText, importTab === 'mobile' && { color: accent }]}>Device Contacts</Text>
            </View>
          </Pressable>
          <Pressable
            onPress={() => setImportTab('csv')}
            style={[styles.tabBtn, importTab === 'csv' && { borderBottomColor: accent, borderBottomWidth: 2 }]}
          >
            <View style={styles.iconRow}>
              <FileSpreadsheet size={14} color={importTab === 'csv' ? accent : COLORS.textMuted} />
              <Text style={[styles.tabText, importTab === 'csv' && { color: accent }]}>Paste CSV</Text>
            </View>
          </Pressable>
        </View>

        {importTab === 'csv' ? (
          <View style={{ gap: 8, marginTop: 12 }}>
            <Text style={styles.helperText}>
              Columns: Business Name, Contact Person, Phone, Email, Category, City, State
            </Text>
            <Input value={csvText} onChangeText={setCsvText} multiline numberOfLines={4} />
            <Button label="Parse CSV Rows" size="sm" variant="outline" onPress={parseCsvInput} />
          </View>
        ) : (
          <Text style={[styles.helperText, { marginTop: 12 }]}>
            Simulated device contacts preview (native Contacts permission not installed). Duplicates are unchecked automatically.
          </Text>
        )}

        <ScrollView style={{ maxHeight: 240, marginTop: 12 }}>
          <View style={{ gap: 8 }}>
            {activeImportRows.map((row) => {
              const dup = checkDuplicate(row);
              return (
                <Pressable
                  key={row.id}
                  disabled={!!row.error}
                  onPress={() =>
                    setActiveImportRows((prev) =>
                      prev.map((r) => (r.id === row.id ? { ...r, selected: !r.selected } : r))
                    )
                  }
                  style={[
                    styles.importRow,
                    row.selected && { borderColor: accent, backgroundColor: COLORS.surfaceSubtle },
                  ]}
                >
                  <View style={[styles.checkbox, row.selected && { backgroundColor: accent, borderColor: accent }]}>
                    {row.selected ? <Check size={12} color={COLORS.white} /> : null}
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.importName}>{row.businessName || '(Unnamed)'}</Text>
                    <Text style={styles.importMeta}>
                      {row.contactPerson} • {row.phone} • {row.city}
                    </Text>
                    {row.error ? (
                      <Text style={styles.dupErr}>{row.error}</Text>
                    ) : dup ? (
                      <Text style={styles.dupWarn}>Duplicate: {dup}</Text>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
            {activeImportRows.length === 0 ? (
              <Text style={styles.helperText}>No parsed rows yet.</Text>
            ) : null}
          </View>
        </ScrollView>

        <Button
          label={`Import Selected (${activeImportRows.filter((r) => r.selected && !r.error).length})`}
          fullWidth
          accentColor={accent}
          style={{ marginTop: 16 }}
          onPress={handleConfirmImport}
        />
      </BottomSheet>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 32 },
  chipRow: { flexDirection: 'row', gap: 8, paddingVertical: 2 },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textSecondary },
  smallChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: RADIUS.full,
    backgroundColor: COLORS.surfaceSubtle,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  smallChipText: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary },
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  code: { fontSize: 11, fontWeight: '600', color: COLORS.textMuted },
  name: { fontSize: FONT_SIZE.md, fontWeight: '700', color: COLORS.textPrimary, marginTop: 2 },
  contact: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 1 },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: SPACING.md,
    paddingTop: SPACING.sm,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: SPACING.sm },
  iconRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary },
  tabRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: COLORS.border },
  tabBtn: { flex: 1, paddingVertical: 10, alignItems: 'center' },
  tabText: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textMuted },
  helperText: { fontSize: 11, color: COLORS.textMuted, lineHeight: 16 },
  importRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: SPACING.sm,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  importName: { fontSize: FONT_SIZE.xs, fontWeight: '700', color: COLORS.textPrimary },
  importMeta: { fontSize: 11, color: COLORS.textSecondary, marginTop: 1 },
  dupWarn: { fontSize: 11, color: COLORS.warningFg, marginTop: 2, fontWeight: '600' },
  dupErr: { fontSize: 11, color: COLORS.dangerFg, marginTop: 2, fontWeight: '600' },
});
