// import { StatusBar } from 'expo-status-bar';
// import { StyleSheet, Text, View } from 'react-native';

// export default function App() {
//   return (
//     <View style={styles.container}>
//       <Text>Open up App.tsx to start working on your app!</Text>
//       <StatusBar style="auto" />
//     </View>
//   );
// }

// const styles = StyleSheet.create({
//   container: {
//     flex: 1,
//     backgroundColor: '#fff',
//     alignItems: 'center',
//     justifyContent: 'center',
//   },
// });


import React, { useState } from "react";

import {
  SafeAreaView,
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
} from "react-native";

import { StatusBar } from "expo-status-bar";

export default function App() {
  const { width } = useWindowDimensions();
  const isSmallScreen = width < 600;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const handleLogin = () => {
    if (!email.trim() || !password.trim()) {
      alert("Please enter your email and password.");
      return;
    }

    alert("Login UI working. Authentication will be integrated later.");
  };

  return (
    <SafeAreaView style={styles.safeArea}>
    <StatusBar style="dark" />

      {/* HEADER */}
      <View
        style={[
          styles.header,
          { paddingHorizontal: isSmallScreen ? 18 : 30 },
        ]}
      >
        <View style={styles.brandContainer}>
          <View style={styles.logo}>
            <Text style={styles.logoText}>R</Text>
          </View>

          <View style={styles.brandInfo}>
            <Text style={styles.brandName}>Resonira ERP</Text>
            <Text style={styles.brandSubtitle}>
              Multi-Tenant Enterprise Resource Platform by Resonira Technologies
            </Text>
          </View>
        </View>

        <View style={styles.securityContainer}>
          <Text style={styles.securityIcon}>♢</Text>
          {!isSmallScreen && (
            <Text style={styles.securityText}>
              Strict Tenant Isolation & Role-Scoped Access
            </Text>
          )}
        </View>
      </View>

      {/* LOGIN CONTENT */}
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View
            style={[
              styles.loginCard,
              {
                padding: isSmallScreen ? 24 : 40,
              },
            ]}
          >
            <Text style={styles.heading}>
              Sign in to your account
            </Text>

            <Text style={styles.description}>
              Enter your email or username and password to access your
              authorized workspace.
            </Text>

            {/* EMAIL */}
            <Text style={styles.label}>Email</Text>

            <TextInput
              style={styles.input}
              placeholder="Enter your email or username"
              placeholderTextColor="#94A3B8"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              keyboardType="email-address"
            />

            {/* PASSWORD */}
            <Text style={styles.label}>Password</Text>

            <View style={styles.passwordContainer}>
              <Text style={styles.lockIcon}>♙</Text>

              <TextInput
                style={styles.passwordInput}
                placeholder="Enter your password"
                placeholderTextColor="#94A3B8"
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
              />

              <Pressable
                onPress={() => setShowPassword(!showPassword)}
              >
                <Text style={styles.eyeIcon}>
                  {showPassword ? "◉" : "◎"}
                </Text>
              </Pressable>
            </View>

            {/* REMEMBER ME */}
            <View style={styles.optionsRow}>
              <Pressable
                style={styles.rememberContainer}
                onPress={() => setRememberMe(!rememberMe)}
              >
                <View
                  style={[
                    styles.checkbox,
                    rememberMe && styles.checkboxActive,
                  ]}
                >
                  {rememberMe && (
                    <Text style={styles.checkmark}>✓</Text>
                  )}
                </View>

                <Text style={styles.rememberText}>
                  Remember me
                </Text>
              </Pressable>

              <Pressable
                onPress={() =>
                  alert("Forgot password functionality will be added later.")
                }
              >
                <Text style={styles.forgotPassword}>
                  Forgot password?
                </Text>
              </Pressable>
            </View>

            {/* SIGN IN BUTTON */}
            <Pressable
              style={styles.loginButton}
              onPress={handleLogin}
            >
              <Text style={styles.loginButtonText}>
                Sign in
              </Text>

              <Text style={styles.arrow}>→</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: "#F8FAFC",
  },

  header: {
    minHeight: 96,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: "#E8EDF4",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
  },

  brandContainer: {
    flexDirection: "row",
    alignItems: "center",
    flexShrink: 1,
  },

  logo: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: "#5145E5",
    alignItems: "center",
    justifyContent: "center",
  },

  logoText: {
    color: "#FFFFFF",
    fontSize: 29,
    fontWeight: "bold",
  },

  brandInfo: {
    marginLeft: 15,
    flexShrink: 1,
  },

  brandName: {
    fontSize: 19,
    fontWeight: "800",
    color: "#172033",
  },

  brandSubtitle: {
    fontSize: 14,
    color: "#64748B",
    marginTop: 3,
  },

  securityContainer: {
    flexDirection: "row",
    alignItems: "center",
    marginLeft: 10,
  },

  securityIcon: {
    color: "#059669",
    fontSize: 23,
    marginRight: 8,
  },

  securityText: {
    color: "#475569",
    fontSize: 14,
  },

  container: {
    flex: 1,
  },

  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 40,
  },

  loginCard: {
    width: "100%",
    maxWidth: 578,
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#E5EAF0",
    shadowColor: "#172033",
    shadowOffset: {
      width: 0,
      height: 3,
    },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 3,
  },

  heading: {
    fontSize: 28,
    fontWeight: "800",
    color: "#172033",
  },

  description: {
    fontSize: 16,
    lineHeight: 28,
    color: "#475569",
    marginTop: 8,
    marginBottom: 20,
  },

  label: {
    fontSize: 15,
    fontWeight: "700",
    color: "#172033",
    marginTop: 16,
    marginBottom: 9,
  },

  input: {
    height: 52,
    backgroundColor: "#EEF4FF",
    borderRadius: 12,
    paddingHorizontal: 16,
    fontSize: 16,
    color: "#172033",
    borderWidth: 1,
    borderColor: "#E0E8F5",
  },

  passwordContainer: {
    height: 52,
    backgroundColor: "#EEF4FF",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E0E8F5",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
  },

  lockIcon: {
    fontSize: 20,
    color: "#94A3B8",
    marginRight: 12,
  },

  passwordInput: {
    flex: 1,
    fontSize: 16,
    color: "#172033",
  },

  eyeIcon: {
    fontSize: 22,
    color: "#94A3B8",
    paddingHorizontal: 4,
  },

  optionsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 22,
  },

  rememberContainer: {
    flexDirection: "row",
    alignItems: "center",
  },

  checkbox: {
    width: 18,
    height: 18,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: "#CBD5E1",
    alignItems: "center",
    justifyContent: "center",
  },

  checkboxActive: {
    backgroundColor: "#5145E5",
    borderColor: "#5145E5",
  },

  checkmark: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "bold",
  },

  rememberText: {
    fontSize: 15,
    color: "#475569",
    marginLeft: 9,
  },

  forgotPassword: {
    fontSize: 15,
    color: "#5145E5",
    fontWeight: "600",
  },

  loginButton: {
    height: 53,
    backgroundColor: "#5145E5",
    borderRadius: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 27,
  },

  loginButtonText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "700",
  },

  arrow: {
    color: "#FFFFFF",
    fontSize: 21,
    marginLeft: 12,
  },
});
