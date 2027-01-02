import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Building2, LogOut, Mail, MapPin, Phone, Shield } from 'lucide-react-native';
import { TenantLogoMark } from '@/components/branding/Logos';
import { AppHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuthStore } from '@/store/useAuthStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';

export const ProfileScreen: React.FC = () => {
  const router = useRouter();
  const signOut = useAuthStore((s) => s.signOut);
  const { user, tenant, accent, accentSoft } = usePermissions();
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (!user) return null;

  const handleSignOut = async () => {
    setConfirmOpen(false);
    await signOut();
    router.replace('/(auth)/login');
  };

  return (
    <View style={styles.root}>
      <AppHeader title="Profile & Access" subtitle="Account details & session" showBack />
      <ScrollView contentContainerStyle={styles.body}>
        <Card>
          <View style={styles.hero}>
            <View style={[styles.avatar, { backgroundColor: accentSoft }]}>
              <Text style={[styles.avatarText, { color: accent }]}>{user.avatarInitials}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{user.name}</Text>
              <Text style={styles.desig}>{user.designation}</Text>
              <View style={{ marginTop: 6 }}>
                <StatusPill label={user.roleLabel} tone="accent" />
              </View>
            </View>
          </View>
        </Card>

        <Card>
          <CardHeader title="Workspace Information" />
          <View style={styles.infoList}>
            <View style={styles.infoRow}>
              <Building2 size={16} color={COLORS.textMuted} />
              <Text style={styles.infoLabel}>Workspace</Text>
              <View style={styles.workspaceVal}>
                <TenantLogoMark tenant={tenant} size={22} />
                <Text style={styles.workspaceName} numberOfLines={1}>
                  {tenant ? `${tenant.name} (${tenant.code})` : '—'}
                </Text>
              </View>
            </View>
            <View style={styles.infoRow}>
              <Mail size={16} color={COLORS.textMuted} />
              <Text style={styles.infoLabel}>Email</Text>
              <Text style={styles.infoVal}>{user.email}</Text>
            </View>
            <View style={styles.infoRow}>
              <Phone size={16} color={COLORS.textMuted} />
              <Text style={styles.infoLabel}>Phone</Text>
              <Text style={styles.infoVal}>{user.phone}</Text>
            </View>
            <View style={styles.infoRow}>
              <MapPin size={16} color={COLORS.textMuted} />
              <Text style={styles.infoLabel}>Branch</Text>
              <Text style={styles.infoVal}>{user.branchName ?? 'HQ'}</Text>
            </View>
            <View style={styles.infoRow}>
              <Shield size={16} color={COLORS.textMuted} />
              <Text style={styles.infoLabel}>Employee ID</Text>
              <Text style={styles.infoVal}>{user.employeeCode}</Text>
            </View>
          </View>
        </Card>

        <Button
          label="Sign Out"
          variant="danger"
          fullWidth
          icon={<LogOut size={16} color={COLORS.white} />}
          onPress={() => setConfirmOpen(true)}
        />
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
  body: { padding: SPACING.lg, gap: SPACING.md, paddingBottom: 40 },
  hero: { flexDirection: 'row', alignItems: 'center', gap: SPACING.lg },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: RADIUS.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: FONT_SIZE.xl, fontWeight: '800' },
  name: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.textPrimary },
  desig: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 2 },
  infoList: { gap: 12 },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  infoLabel: { width: 88, fontSize: FONT_SIZE.xs, color: COLORS.textMuted, fontWeight: '600' },
  infoVal: { flex: 1, fontSize: FONT_SIZE.xs, color: COLORS.textPrimary, fontWeight: '600', textAlign: 'right' },
  workspaceVal: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6, minWidth: 0 },
  workspaceName: { fontSize: FONT_SIZE.xs, color: COLORS.textPrimary, fontWeight: '600', flexShrink: 1 },
});
