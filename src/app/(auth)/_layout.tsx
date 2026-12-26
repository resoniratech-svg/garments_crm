import React from 'react';
import { Redirect, Stack } from 'expo-router';
import { useAuthStore } from '@/store/useAuthStore';

export default function AuthLayout() {
  const currentUser = useAuthStore((s) => s.currentUser);
  if (currentUser) {
    return <Redirect href="/(app)/(tabs)" />;
  }
  return <Stack screenOptions={{ headerShown: false }} />;
}
