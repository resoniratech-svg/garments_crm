import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const SESSION_KEY = 'resonira.mobile.session.v1';
const REMEMBERED_EMAIL_KEY = 'resonira.mobile.remembered_email';

export interface StoredSession {
  userId: string;
  tenantId: string;
  email: string;
  rememberMe: boolean;
  createdAt: string;
}

export async function saveSession(session: StoredSession): Promise<void> {
  const value = JSON.stringify(session);
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(SESSION_KEY, value);
    return;
  }
  await SecureStore.setItemAsync(SESSION_KEY, value);
}

export async function loadSession(): Promise<StoredSession | null> {
  try {
    const raw =
      Platform.OS === 'web'
        ? await AsyncStorage.getItem(SESSION_KEY)
        : await SecureStore.getItemAsync(SESSION_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StoredSession;
  } catch {
    return null;
  }
}

export async function clearSession(): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      await AsyncStorage.removeItem(SESSION_KEY);
    } else {
      await SecureStore.deleteItemAsync(SESSION_KEY);
    }
  } catch {
    // Ignore storage cleanup errors
  }
}

export async function saveRememberedEmail(email: string | null): Promise<void> {
  if (email) {
    await AsyncStorage.setItem(REMEMBERED_EMAIL_KEY, email);
  } else {
    await AsyncStorage.removeItem(REMEMBERED_EMAIL_KEY);
  }
}

export async function loadRememberedEmail(): Promise<string> {
  try {
    return (await AsyncStorage.getItem(REMEMBERED_EMAIL_KEY)) ?? '';
  } catch {
    return '';
  }
}

export const zustandAsyncStorage = {
  getItem: (name: string) => AsyncStorage.getItem(name),
  setItem: (name: string, value: string) => AsyncStorage.setItem(name, value),
  removeItem: (name: string) => AsyncStorage.removeItem(name),
};
