import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { AlertCircle, CheckCircle2, QrCode } from 'lucide-react-native';
import { AppHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { StatusPill } from '@/components/ui/StatusPill';
import { usePermissions } from '@/hooks/usePermissions';
import { useSalesStore } from '@/store/useSalesStore';
import { COLORS, FONT_SIZE, RADIUS, SPACING } from '@/theme';
import { formatTenantCurrency } from '@/utils/currency';

export function extractScanCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const fromCode = url.searchParams.get('code');
      const fromSku = url.searchParams.get('sku');
      if (fromCode && fromCode.trim()) return fromCode.trim();
      if (fromSku && fromSku.trim()) return fromSku.trim();
    } catch {
      // Fallback safely to query regex for malformed URLs on RN engines
      const match = trimmed.match(/[?&](?:code|sku)=([^&#]+)/i);
      if (match && match[1]) {
        try {
          return decodeURIComponent(match[1]).trim();
        } catch {
          return match[1].trim();
        }
      }
      return trimmed;
    }
    // URL parsed cleanly but lacked ?code= or ?sku=
    const match = trimmed.match(/[?&](?:code|sku)=([^&#]+)/i);
    if (match && match[1]) {
      try {
        return decodeURIComponent(match[1]).trim();
      } catch {
        return match[1].trim();
      }
    }
  }
  return trimmed;
}

export const QrScannerScreen: React.FC = () => {
  const { tenant } = usePermissions();
  const products = useSalesStore((s) => s.products);
  const stockBalances = useSalesStore((s) => s.stockBalances);
  const [scanInput, setScanInput] = useState('');
  const [submittedCode, setSubmittedCode] = useState('');

  const match = useMemo(() => {
    const clean = extractScanCode(submittedCode).toLowerCase();
    if (!clean) return null;
    for (const p of products) {
      for (const v of p.variants) {
        if (
          v.sku.toLowerCase() === clean ||
          v.qrCodeValue.toLowerCase() === clean ||
          v.barcodeValue.toLowerCase() === clean
        ) {
          const bal = stockBalances.find((s) => s.variantId === v.id);
          return { product: p, variant: v, bal };
        }
      }
    }
    return undefined;
  }, [submittedCode, products, stockBalances]);

  return (
    <View style={styles.root}>
      <AppHeader title="QR / Barcode Lookup" subtitle="Instant garment SKU verification" showBack />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Card>
          <CardHeader
            title="Lookup Garment Tag"
            subtitle="Enter a SKU, barcode, QR code, or QR URL with ?code= / ?sku=."
          />
          <Input
            placeholder="Scan or type SKU / barcode..."
            value={scanInput}
            onChangeText={setScanInput}
            autoCapitalize="characters"
            leftIcon={<QrCode size={18} color={COLORS.textPlaceholder} />}
          />
          <Button
            label="Verify Code"
            fullWidth
            style={{ marginTop: 12 }}
            onPress={() => setSubmittedCode(scanInput)}
          />
          <View style={styles.sampleRow}>
            {['ALP-SH-NV-M', 'ALP-DN-IN-32', 'ALP-KT-IV-L'].map((code) => (
              <Button
                key={code}
                label={code}
                size="sm"
                variant="outline"
                onPress={() => {
                  setScanInput(code);
                  setSubmittedCode(code);
                }}
              />
            ))}
          </View>
        </Card>

        {submittedCode && match ? (
          <Card>
            <View style={styles.statusRow}>
              <CheckCircle2 size={20} color={COLORS.success} />
              <Text style={[styles.statusTitle, { color: COLORS.successFg }]}>Valid Tenant Garment</Text>
            </View>
            <Text style={styles.productName}>{match.product.name}</Text>
            <Text style={styles.meta}>
              SKU: {match.variant.sku} • {match.variant.colour} • Size {match.variant.size}
            </Text>
            <View style={styles.metricsRow}>
              <View style={styles.metricBox}>
                <Text style={styles.metricLabel}>Wholesale Price</Text>
                <Text style={styles.metricValue}>
                  {formatTenantCurrency(tenant, match.variant.sellingPrice)}
                </Text>
              </View>
              <View style={styles.metricBox}>
                <Text style={styles.metricLabel}>Available Stock</Text>
                <Text style={styles.metricValue}>
                  {match.bal
                    ? match.bal.onHand - match.bal.reserved - match.bal.damaged
                    : match.variant.stockOnHand}{' '}
                  {match.product.unit}s
                </Text>
              </View>
            </View>
            <View style={{ marginTop: 10 }}>
              <StatusPill label={`Tax ${match.product.taxPercent}% GST`} tone="info" hideDot />
            </View>
          </Card>
        ) : submittedCode ? (
          <Card>
            <View style={styles.statusRow}>
              <AlertCircle size={20} color={COLORS.danger} />
              <Text style={[styles.statusTitle, { color: COLORS.dangerFg }]}>Code Not Found</Text>
            </View>
            <Text style={styles.meta}>
              "{submittedCode}" does not match any garment SKU, QR code, or barcode in {tenant?.name}.
            </Text>
          </Card>
        ) : null}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg, gap: SPACING.md },
  sampleRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  statusTitle: { fontSize: FONT_SIZE.sm, fontWeight: '700' },
  productName: { fontSize: FONT_SIZE.lg, fontWeight: '800', color: COLORS.textPrimary },
  meta: { fontSize: FONT_SIZE.xs, color: COLORS.textSecondary, marginTop: 4 },
  metricsRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  metricBox: {
    flex: 1,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceSubtle,
  },
  metricLabel: { fontSize: 11, color: COLORS.textMuted, fontWeight: '600' },
  metricValue: { fontSize: FONT_SIZE.md, fontWeight: '800', color: COLORS.textPrimary, marginTop: 3 },
});
