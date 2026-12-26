import React from 'react';
import { Redirect } from 'expo-router';
import { LoadingState } from '@/components/ui/LoadingState';
import { useAuthStore } from '@/store/useAuthStore';

export default function IndexGate() {
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const currentUser = useAuthStore((s) => s.currentUser);

  if (!isHydrated) {
    return <LoadingState message="Restoring workspace session..." />;
  }

  return currentUser ? <Redirect href="/(app)/(tabs)" /> : <Redirect href="/(auth)/login" />;
}
