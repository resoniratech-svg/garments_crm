import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
} from 'lucide-react-native';
import { useAuthStore } from '@/store/useAuthStore';
import { COLORS, FONT_SIZE, RADIUS, SHADOWS, SPACING } from '@/theme';
import { Button } from '@/components/ui/Button';

export const LoginScreen: React.FC = () => {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isSmallScreen = width < 600;

  const signIn = useAuthStore((s) => s.signIn);
  const rememberedEmail = useAuthStore((s) => s.rememberedEmail);
  const authError = useAuthStore((s) => s.authError);
  const clearError = useAuthStore((s) => s.clearError);
  const isLoading = useAuthStore((s) => s.isLoading);

  const [email, setEmail] = useState(rememberedEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    },
    []
  );

  const scrollToEndOnFocus = () => {
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 120);
  };

  useEffect(() => {
    if (rememberedEmail && !email) setEmail(rememberedEmail);
  }, [rememberedEmail]);

  const handleLogin = async () => {
    const res = await signIn({ identifier: email, password, rememberMe });
    if (res.ok) {
      router.replace('/(app)/(tabs)');
    }
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <StatusBar style="dark" />

      {/* Header matching existing mobile login & web LoginPage */}
      <View style={[styles.header, { paddingHorizontal: isSmallScreen ? 18 : 30 }]}>
        <View style={styles.brandContainer}>
          <View style={styles.logo}>
            <Text style={styles.logoText}>R</Text>
          </View>
          <View style={styles.brandInfo}>
            <Text style={styles.brandName}>Resonira ERP</Text>
            <Text style={styles.brandSubtitle} numberOfLines={2}>
              Multi-Tenant Enterprise Resource Platform by Resonira Technologies
            </Text>
          </View>
        </View>
        {!isSmallScreen ? (
          <View style={styles.securityContainer}>
            <ShieldCheck size={18} color={COLORS.success} />
            <Text style={styles.securityText}>Strict Tenant Isolation & Role-Scoped Access</Text>
          </View>
        ) : null}
      </View>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={[styles.loginCard, { padding: isSmallScreen ? 24 : 36 }]}>
            <Text style={styles.heading}>Sign in to your account</Text>
            <Text style={styles.description}>
              Enter your email or username and password to access your authorized workspace.
            </Text>

            {authError ? (
              <View style={styles.errorBanner}>
                <AlertCircle size={18} color={COLORS.danger} style={{ marginTop: 1 }} />
                <Text style={styles.errorText}>{authError}</Text>
              </View>
            ) : null}

            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.input}
              placeholder="name@company.com"
              placeholderTextColor={COLORS.textPlaceholder}
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                if (authError) clearError();
              }}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              returnKeyType="next"
              onSubmitEditing={() => passwordRef.current?.focus()}
            />

            <Text style={styles.label}>Password</Text>
            <View style={styles.passwordContainer}>
              <Lock size={18} color={COLORS.textPlaceholder} style={{ marginRight: 10 }} />
              <TextInput
                ref={passwordRef}
                style={styles.passwordInput}
                placeholder="Enter your password"
                placeholderTextColor={COLORS.textPlaceholder}
                value={password}
                onChangeText={(v) => {
                  setPassword(v);
                  if (authError) clearError();
                }}
                secureTextEntry={!showPassword}
                autoCapitalize="none"
                returnKeyType="done"
                onFocus={scrollToEndOnFocus}
                onSubmitEditing={handleLogin}
              />
              <Pressable onPress={() => setShowPassword((s) => !s)} hitSlop={8}>
                {showPassword ? (
                  <EyeOff size={18} color={COLORS.textMuted} />
                ) : (
                  <Eye size={18} color={COLORS.textMuted} />
                )}
              </Pressable>
            </View>

            <View style={styles.optionsRow}>
              <Pressable
                style={styles.rememberContainer}
                onPress={() => setRememberMe((r) => !r)}
              >
                <View style={[styles.checkbox, rememberMe && styles.checkboxActive]}>
                  {rememberMe ? <Check size={12} color={COLORS.white} strokeWidth={3} /> : null}
                </View>
                <Text style={styles.rememberText}>Remember me</Text>
              </Pressable>

              <Pressable onPress={() => router.push('/(auth)/forgot-password')} hitSlop={6}>
                <Text style={styles.forgotPassword}>Forgot password?</Text>
              </Pressable>
            </View>

            <Button
              label="Sign in"
              size="lg"
              fullWidth
              loading={isLoading}
              accentColor={COLORS.accentLogin}
              trailingIcon={<ArrowRight size={18} color={COLORS.white} />}
              onPress={handleLogin}
              style={{ marginTop: 26, borderRadius: 11 }}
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
  header: {
    minHeight: 84,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: SPACING.md,
  },
  brandContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    gap: 12,
  },
  logo: {
    width: 40,
    height: 40,
    borderRadius: RADIUS.lg,
    backgroundColor: COLORS.accentLogin,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: {
    color: COLORS.white,
    fontSize: 24,
    fontWeight: '800',
  },
  brandInfo: {
    flexShrink: 1,
  },
  brandName: {
    fontSize: 18,
    fontWeight: '800',
    color: COLORS.textHeading,
  },
  brandSubtitle: {
    fontSize: FONT_SIZE.xs,
    color: COLORS.textMuted,
    marginTop: 2,
  },
  securityContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 12,
  },
  securityText: {
    color: COLORS.textSecondary,
    fontSize: FONT_SIZE.xs,
    fontWeight: '500',
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xxl,
  },
  loginCard: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.xxl,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    ...SHADOWS.card,
  },
  heading: {
    fontSize: FONT_SIZE.xxl + 2,
    fontWeight: '800',
    color: COLORS.textHeading,
  },
  description: {
    fontSize: FONT_SIZE.base,
    lineHeight: 22,
    color: COLORS.textSecondary,
    marginTop: 6,
    marginBottom: 16,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: SPACING.md,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.dangerSoft,
    borderWidth: 1,
    borderColor: COLORS.dangerBorder,
    marginBottom: 12,
  },
  errorText: {
    flex: 1,
    fontSize: FONT_SIZE.xs,
    color: COLORS.dangerFg,
    lineHeight: 18,
  },
  label: {
    fontSize: FONT_SIZE.base,
    fontWeight: '700',
    color: COLORS.textHeading,
    marginTop: 14,
    marginBottom: 8,
  },
  input: {
    height: 50,
    backgroundColor: COLORS.surfaceInput,
    borderRadius: RADIUS.lg,
    paddingHorizontal: 14,
    fontSize: FONT_SIZE.md,
    color: COLORS.textHeading,
    borderWidth: 1,
    borderColor: COLORS.borderInput,
  },
  passwordContainer: {
    height: 50,
    backgroundColor: COLORS.surfaceInput,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.borderInput,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  passwordInput: {
    flex: 1,
    fontSize: FONT_SIZE.md,
    color: COLORS.textHeading,
  },
  optionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 20,
  },
  rememberContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: COLORS.neutralBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxActive: {
    backgroundColor: COLORS.accentLogin,
    borderColor: COLORS.accentLogin,
  },
  rememberText: {
    fontSize: FONT_SIZE.base,
    color: COLORS.textSecondary,
  },
  forgotPassword: {
    fontSize: FONT_SIZE.base,
    color: COLORS.accentLogin,
    fontWeight: '600',
  },
});
