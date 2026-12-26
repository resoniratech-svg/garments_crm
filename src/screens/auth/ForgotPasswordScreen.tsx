import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Mail } from 'lucide-react-native';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { useAuthStore } from '@/store/useAuthStore';
import { COLORS, FONT_SIZE, RADIUS, SHADOWS, SPACING } from '@/theme';

export const ForgotPasswordScreen: React.FC = () => {
  const router = useRouter();
  const addToast = useAuthStore((s) => s.addToast);
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = () => {
    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid corporate email address.');
      return;
    }
    setError('');
    addToast({
      title: 'Reset request sent',
      description: 'Contact your Company Super Admin if you do not receive a link shortly.',
      tone: 'success',
    });
    router.back();
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Pressable onPress={() => router.back()} style={styles.backBtn}>
            <ArrowLeft size={18} color={COLORS.textPrimary} />
            <Text style={styles.backText}>Back to Sign in</Text>
          </Pressable>

          <View style={styles.card}>
            <Text style={styles.title}>Reset workspace password</Text>
            <Text style={styles.subtitle}>
              Password recovery links are dispatched by your Company Super Admin or verified corporate email.
            </Text>

            <Input
              label="Corporate Email"
              variant="tinted"
              placeholder="name@company.com"
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                setError('');
              }}
              error={error}
              autoCapitalize="none"
              keyboardType="email-address"
              leftIcon={<Mail size={18} color={COLORS.textPlaceholder} />}
              containerStyle={{ marginTop: 16 }}
            />

            <Button
              label="Send Reset Request"
              size="lg"
              fullWidth
              accentColor={COLORS.accentLogin}
              onPress={handleSubmit}
              style={{ marginTop: 22 }}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: SPACING.xl,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: SPACING.lg,
  },
  backText: {
    fontSize: FONT_SIZE.base,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xxl,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    padding: SPACING.xxl,
    ...SHADOWS.card,
  },
  title: {
    fontSize: FONT_SIZE.xxl,
    fontWeight: '800',
    color: COLORS.textHeading,
  },
  subtitle: {
    fontSize: FONT_SIZE.sm,
    color: COLORS.textSecondary,
    marginTop: 6,
    lineHeight: 20,
  },
});
