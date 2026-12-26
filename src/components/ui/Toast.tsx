import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuthStore } from '@/store/useAuthStore';
import { COLORS, FONT_SIZE, RADIUS, SHADOWS, SPACING } from '@/theme';

export const ToastContainer: React.FC = () => {
  const toasts = useAuthStore((s) => s.toasts);
  const dismissToast = useAuthStore((s) => s.dismissToast);
  const insets = useSafeAreaInsets();

  if (toasts.length === 0) return null;

  return (
    <View style={[styles.container, { top: Math.max(insets.top, 8) + 8 }]} pointerEvents="box-none">
      {toasts.map((t) => {
        const iconColor =
          t.tone === 'success'
            ? COLORS.success
            : t.tone === 'error'
            ? COLORS.danger
            : t.tone === 'warning'
            ? COLORS.warning
            : COLORS.info;

        const Icon =
          t.tone === 'success' ? CheckCircle2 : t.tone === 'error' || t.tone === 'warning' ? AlertCircle : Info;

        return (
          <View key={t.id} style={styles.toast}>
            <Icon size={18} color={iconColor} style={{ marginTop: 1 }} />
            <View style={styles.textWrap}>
              <Text style={styles.title}>{t.title}</Text>
              {t.description ? <Text style={styles.desc}>{t.description}</Text> : null}
            </View>
            <Pressable onPress={() => dismissToast(t.id)} hitSlop={8}>
              <X size={16} color={COLORS.textMuted} />
            </Pressable>
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: SPACING.lg,
    right: SPACING.lg,
    gap: 8,
    zIndex: 999,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.lg,
    padding: SPACING.md,
    gap: 10,
    ...SHADOWS.elevated,
  },
  textWrap: {
    flex: 1,
  },
  title: {
    fontSize: FONT_SIZE.sm,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  desc: {
    fontSize: FONT_SIZE.xs,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
});
