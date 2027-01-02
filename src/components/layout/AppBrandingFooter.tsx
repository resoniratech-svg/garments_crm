import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ResoniraLogoMark } from '@/components/branding/Logos';
import { usePermissions } from '@/hooks/usePermissions';
import { COLORS, SPACING } from '@/theme';
import { TenantConfig } from '@/types/erp';

export type FooterTenantInput = Pick<TenantConfig, 'name' | 'code' | 'timezone'>;

/**
 * Formats an IANA timezone string with its short abbreviation when available,
 * derived dynamically via Intl.DateTimeFormat without hardcoding any tenant zone.
 */
export function formatTenantTimezoneLabel(timezone?: string | null): string {
  const raw = timezone?.trim() ?? '';
  if (!raw) return '';
  if (raw.includes('(') && raw.includes(')')) return raw;

  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: raw,
      timeZoneName: 'short',
    }).formatToParts(new Date());
    const abbr = parts.find((p) => p.type === 'timeZoneName')?.value?.trim();
    return abbr ? `${raw} (${abbr})` : raw;
  } catch {
    return raw;
  }
}

export function buildFooterTenantInfo(tenant?: FooterTenantInput | null): {
  tenantName: string;
  tenantCode: string;
  timezoneLabel: string;
  hasWorkspace: boolean;
} {
  const tenantName = tenant?.name?.trim() ?? '';
  const tenantCode = tenant?.code?.trim() ?? '';
  const timezoneLabel = formatTenantTimezoneLabel(tenant?.timezone);
  return {
    tenantName,
    tenantCode,
    timezoneLabel,
    hasWorkspace: Boolean(tenantName || tenantCode || timezoneLabel),
  };
}

/**
 * Global authenticated branding footer mirroring Web AppShell's persistent footer.
 * Always reflects the live active tenant and never hardcodes any client identity.
 */
export const AppBrandingFooter: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { tenant } = usePermissions();

  const info = useMemo(() => buildFooterTenantInfo(tenant), [tenant]);

  return (
    <View
      style={[
        styles.wrap,
        { paddingBottom: Math.max(insets.bottom, 6) },
      ]}
      accessibilityRole="summary"
    >
      <View style={styles.productRow}>
        <ResoniraLogoMark size={16} />
        <Text style={styles.productText}>
          <Text style={styles.productStrong}>Resonira ERP</Text>
          {' • Developed by Resonira Technologies'}
        </Text>
      </View>

      {info.hasWorkspace ? (
        <Text style={styles.tenantText} numberOfLines={2}>
          {info.tenantName ? (
            <>
              {'Tenant Workspace: '}
              <Text style={styles.tenantStrong}>{info.tenantName}</Text>
            </>
          ) : null}
          {info.tenantCode ? `${info.tenantName ? ' ' : 'Tenant Workspace: '}(${info.tenantCode})` : ''}
          {info.timezoneLabel
            ? `${info.tenantName || info.tenantCode ? ' • ' : ''}${info.timezoneLabel}`
            : ''}
        </Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: COLORS.surface,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    paddingHorizontal: SPACING.md,
    paddingTop: 6,
    gap: 2,
    alignItems: 'center',
  },
  productRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  productText: {
    fontSize: 10.5,
    color: COLORS.textMuted,
    textAlign: 'center',
  },
  productStrong: {
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  tenantText: {
    fontSize: 10,
    color: COLORS.textMuted,
    textAlign: 'center',
    lineHeight: 14,
  },
  tenantStrong: {
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
});
