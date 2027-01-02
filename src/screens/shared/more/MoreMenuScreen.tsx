import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  BarChart3,
  Bell,
  Boxes,
  Building2,
  Calendar,
  CalendarOff,
  CheckSquare,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  LogOut,
  MapPin,
  Package,
  PhoneCall,
  QrCode,
  Receipt,
  Target,
  TrendingUp,
  Truck,
  User,
  Users,
} from 'lucide-react-native';
import { AppBrandingFooter } from '@/components/layout/AppBrandingFooter';
import { AppHeader } from '@/components/layout/AppHeader';
import { Card } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuthStore } from '@/store/useAuthStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { ModuleKey } from '@/types/erp';

interface MenuEntry {
  label: string;
  desc: string;
  route: string;
  icon: React.ComponentType<{ size?: number; color?: string }>;
  module?: ModuleKey;
  managerOnly?: boolean;
  requiresApprovalAccess?: boolean;
}

const SECTIONS: Array<{ title: string; items: MenuEntry[] }> = [
  {
    title: 'Organization',
    items: [
      { label: 'Employees', desc: 'Direct reports directory & profiles', route: '/(app)/employees', icon: Users, module: 'employees' },
    ],
  },
  {
    title: 'CRM & Field Activities',
    items: [
      { label: 'Customers', desc: 'Accounts, contacts & timelines', route: '/(app)/customers', icon: Building2, module: 'customers' },
      { label: 'Calls', desc: 'Call logs & follow-up reminders', route: '/(app)/calls', icon: PhoneCall, module: 'calls' },
      { label: 'Calendar', desc: 'Meetings, appointments & deadlines', route: '/(app)/calendar', icon: Calendar, module: 'calendar' },
      { label: 'Tasks', desc: 'Assigned work & completion review', route: '/(app)/tasks', icon: CheckSquare, module: 'tasks' },
      { label: 'Field Visits', desc: 'GPS visit check-in & outcomes', route: '/(app)/visits', icon: MapPin, module: 'visits' },
      { label: 'Route Map', desc: 'Daily stops & Google Maps route', route: '/(app)/route-map', icon: MapPin, module: 'visits' },
      { label: 'Attendance', desc: 'Shift check-in/out & corrections', route: '/(app)/attendance', icon: ClipboardCheck, module: 'attendance' },
      { label: 'Leave Management', desc: 'Requests, balances & approvals', route: '/(app)/leaves', icon: CalendarOff, module: 'leaves' },
    ],
  },
  {
    title: 'Sales & Commercial',
    items: [
      { label: 'Sales Targets', desc: 'Daily/monthly goal progress', route: '/(app)/sales-targets', icon: Target, module: 'sales_targets' },
      { label: 'Quotations', desc: 'Create, send & approve quotes', route: '/(app)/quotations', icon: FileText, module: 'quotations' },
      { label: 'Sales Orders', desc: 'Orders & stock reservation', route: '/(app)/sales-orders', icon: ClipboardList, module: 'sales_orders' },
      { label: 'Dispatch', desc: 'Fulfilment & carrier status', route: '/(app)/dispatch', icon: Truck, module: 'dispatch' },
      { label: 'Invoices', desc: 'Territory billing & dues', route: '/(app)/invoices', icon: Receipt, module: 'invoices' },
      { label: 'Customer Ledger', desc: 'Running debit/credit statements', route: '/(app)/customer-ledger', icon: FileSpreadsheet, module: 'customer_ledger' },
    ],
  },
  {
    title: 'Insights & Products',
    items: [
      { label: 'Approvals Queue', desc: 'Quotes, orders, leaves & attendance', route: '/(app)/approvals', icon: ClipboardCheck, requiresApprovalAccess: true },
      { label: 'Sales Reports', desc: 'Permission-scoped reports', route: '/(app)/reports', icon: FileSpreadsheet, module: 'reports' },
      { label: 'Sales Analytics', desc: 'Trends & conversion metrics', route: '/(app)/analytics', icon: BarChart3, module: 'analytics' },
      { label: 'Product Catalogue', desc: 'Garments SKUs & wholesale pricing', route: '/(app)/catalogue', icon: Package, module: 'product_catalogue' },
      { label: 'QR / Barcode Lookup', desc: 'Verify garment tags', route: '/(app)/qr-scanner', icon: QrCode, module: 'product_catalogue' },
      { label: 'Inventory Stock', desc: 'Available branch quantities', route: '/(app)/inventory', icon: Boxes, module: 'inventory' },
    ],
  },
  {
    title: 'Account',
    items: [
      { label: 'Notifications', desc: 'Workspace alerts & reminders', route: '/(app)/notifications', icon: Bell, module: 'notifications' },
      { label: 'My Profile', desc: 'Role info & workspace details', route: '/(app)/profile', icon: User },
    ],
  },
];

export const MoreMenuScreen: React.FC = () => {
  const router = useRouter();
  const signOut = useAuthStore((s) => s.signOut);
  const { user, can, hasCapability, isManager, accent, accentSoft } = usePermissions();
  const canOpenApprovals =
    hasCapability('approveTransactions') ||
    can('quotations', 'approve') ||
    can('sales_orders', 'approve') ||
    can('leaves', 'approve') ||
    can('attendance', 'approve');
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleSignOut = async () => {
    setConfirmOpen(false);
    await signOut();
    router.replace('/(auth)/login');
  };

  return (
    <View style={styles.root}>
      <AppHeader title="More Modules" subtitle={`${user?.name} • ${user?.roleLabel}`} />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {SECTIONS.map((sec) => {
          const visibleItems = sec.items.filter((item) => {
            if (item.managerOnly && !isManager) return false;
            if (item.requiresApprovalAccess && !canOpenApprovals) return false;
            if (item.module && !can(item.module, 'view')) return false;
            return true;
          });
          if (visibleItems.length === 0) return null;

          return (
            <View key={sec.title} style={styles.section}>
              <Text style={styles.sectionTitle}>{sec.title}</Text>
              <Card style={{ padding: 0, overflow: 'hidden' }}>
                {visibleItems.map((item, idx) => {
                  const Icon = item.icon;
                  return (
                    <Pressable
                      key={item.label}
                      onPress={() => router.push(item.route as any)}
                      style={({ pressed }) => [
                        styles.row,
                        idx > 0 && styles.divider,
                        pressed && { backgroundColor: COLORS.surfaceSubtle },
                      ]}
                    >
                      <View style={[styles.iconBox, { backgroundColor: accentSoft }]}>
                        <Icon size={18} color={accent} />
                      </View>
                      <View style={styles.rowText}>
                        <Text style={styles.rowTitle}>{item.label}</Text>
                        <Text style={styles.rowDesc}>{item.desc}</Text>
                      </View>
                      <ChevronRight size={18} color={COLORS.textPlaceholder} />
                    </Pressable>
                  );
                })}
              </Card>
            </View>
          );
        })}

        <Pressable
          onPress={() => setConfirmOpen(true)}
          style={styles.logoutCard}
        >
          <LogOut size={18} color={COLORS.danger} />
          <Text style={styles.logoutText}>Sign Out</Text>
        </Pressable>

        <View style={styles.futureBox}>
          <TrendingUp size={15} color={COLORS.textMuted} />
          <Text style={styles.futureText}>
            Admin & Super Admin modules are planned in future phases under src/screens/admin/ and src/screens/super-admin/.
          </Text>
        </View>

        <AppBrandingFooter />
      </ScrollView>

      <ConfirmDialog
        visible={confirmOpen}
        title="Sign out of Resonira ERP?"
        description="Your saved session on this device will be cleared."
        confirmLabel="Sign Out"
        destructive
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleSignOut}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.lg, paddingBottom: 40 },
  section: { gap: 8 },
  sectionTitle: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '700',
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    paddingHorizontal: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACING.md + 2,
    paddingVertical: SPACING.md,
    gap: 12,
  },
  divider: {
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: RADIUS.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowText: { flex: 1 },
  rowTitle: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.textPrimary },
  rowDesc: { fontSize: 11, color: COLORS.textMuted, marginTop: 1 },
  logoutCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    borderRadius: RADIUS.lg,
    paddingVertical: 14,
  },
  logoutText: { fontSize: FONT_SIZE.sm, fontWeight: '700', color: COLORS.dangerFg },
  futureBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 6,
  },
  futureText: { flex: 1, fontSize: 11, color: COLORS.textMuted, lineHeight: 16 },
});
