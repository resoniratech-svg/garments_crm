import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { COLORS, FONT_SIZE, RADIUS } from '@/theme';

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'outline' | 'ghost' | 'danger' | 'success';
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
  fullWidth?: boolean;
  accentColor?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}

export const Button: React.FC<ButtonProps> = ({
  label,
  onPress,
  variant = 'primary',
  size = 'md',
  disabled = false,
  loading = false,
  icon,
  trailingIcon,
  fullWidth = false,
  accentColor = COLORS.accent,
  style,
  textStyle,
}) => {
  const height = size === 'sm' ? 36 : size === 'lg' ? 50 : 42;
  const paddingHorizontal = size === 'sm' ? 12 : size === 'lg' ? 20 : 16;
  const fontSize = size === 'sm' ? FONT_SIZE.xs : size === 'lg' ? FONT_SIZE.md : FONT_SIZE.base;

  const bg =
    variant === 'primary'
      ? accentColor
      : variant === 'danger'
      ? COLORS.danger
      : variant === 'success'
      ? COLORS.success
      : variant === 'outline'
      ? COLORS.surface
      : 'transparent';

  const borderColor = variant === 'outline' ? COLORS.border : 'transparent';
  const fg =
    variant === 'outline' || variant === 'ghost' ? COLORS.textPrimary : COLORS.white;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.base,
        {
          height,
          paddingHorizontal,
          backgroundColor: bg,
          borderColor,
          borderWidth: variant === 'outline' ? 1 : 0,
          opacity: disabled || loading ? 0.55 : pressed ? 0.85 : 1,
          alignSelf: fullWidth ? 'stretch' : 'auto',
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : (
        <View style={styles.content}>
          {icon ? <View style={styles.iconLeft}>{icon}</View> : null}
          <Text style={[styles.label, { color: fg, fontSize }, textStyle]} numberOfLines={1}>
            {label}
          </Text>
          {trailingIcon ? <View style={styles.iconRight}>{trailingIcon}</View> : null}
        </View>
      )}
    </Pressable>
  );
};

const styles = StyleSheet.create({
  base: {
    borderRadius: RADIUS.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconLeft: {
    marginRight: 6,
  },
  iconRight: {
    marginLeft: 6,
  },
  label: {
    fontWeight: '600',
  },
});
