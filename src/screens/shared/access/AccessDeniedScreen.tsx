import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Lock } from 'lucide-react-native';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { AppHeader } from '@/components/layout/AppHeader';
import { COLORS, SPACING } from '@/theme';

export const AccessDeniedScreen: React.FC<{ moduleName?: string }> = ({ moduleName }) => {
  const router = useRouter();
  return (
    <View style={styles.root}>
      <AppHeader title="Access Restricted" showBack />
      <View style={styles.body}>
        <Card>
          <EmptyState
            icon={<Lock size={24} color={COLORS.danger} />}
            title={moduleName ? `${moduleName} is restricted` : 'Unauthorized Screen'}
            description="Your current role permissions do not allow viewing this module. Ask your Sales Manager or Admin if you require access."
            action={
              <Button
                label="Back to Dashboard"
                size="sm"
                onPress={() => router.replace('/(app)/(tabs)')}
              />
            }
          />
        </Card>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.background },
  body: { padding: SPACING.lg },
});
