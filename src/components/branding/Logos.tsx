import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  LinearGradient,
  Path,
  Rect,
  Stop,
} from 'react-native-svg';
import { COLORS } from '@/theme';
import { TenantConfig } from '@/types/erp';

/**
 * Resonira Technologies product brand mark — belongs exclusively to product
 * identity surfaces (Login, product attribution footers).
 */
export const ResoniraLogoMark: React.FC<{ size?: number }> = ({ size = 32 }) => (
  <Svg width={size} height={size} viewBox="0 0 36 36" fill="none" accessibilityLabel="Resonira ERP logo">
    <Defs>
      <LinearGradient id="resonira-grad" x1="0" y1="0" x2="36" y2="36" gradientUnits="userSpaceOnUse">
        <Stop offset="0" stopColor="#4F46E5" />
        <Stop offset="1" stopColor="#7C3AED" />
      </LinearGradient>
    </Defs>
    <Rect width="36" height="36" rx="9" fill="url(#resonira-grad)" />
    <Path
      d="M11 25V11H19.5C22.2614 11 24.5 13.0147 24.5 15.5C24.5 17.6486 22.8427 19.4465 20.62 19.895L25 25H20.8L16.9 20.2H14.5V25H11ZM14.5 17.2H19.1C20.1493 17.2 21 16.4389 21 15.5C21 14.5611 20.1493 13.8 19.1 13.8H14.5V17.2Z"
      fill="#FFFFFF"
    />
    <Circle cx="25.5" cy="11.5" r="2.2" fill="#A5B4FC" />
  </Svg>
);

export type TenantLogoInput = Pick<TenantConfig, 'logoVariant' | 'logoUrl' | 'theme' | 'name'>;

/**
 * Client / Tenant logo mark — strictly renders the active tenant's own branding:
 * 1. `tenant.logoUrl` image when available and loaded successfully.
 * 2. Web-equivalent SVG emblem (`hex` | `prism` | `orbit`) tinted with `tenant.theme.accent`.
 * 3. Neutral emblem when tenant data is unavailable (never leaks another tenant).
 */
export const TenantLogoMark: React.FC<{
  tenant?: TenantLogoInput | null;
  size?: number;
}> = ({ tenant, size = 34 }) => {
  const logoUrl = tenant?.logoUrl?.trim() || undefined;
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [logoUrl, tenant?.name]);

  const borderRadius = Math.max(6, Math.round((size / 36) * 10));

  if (logoUrl && !imageFailed) {
    return (
      <View
        style={[
          styles.imageFrame,
          {
            width: size,
            height: size,
            borderRadius,
          },
        ]}
      >
        <Image
          source={{ uri: logoUrl }}
          style={{ width: size, height: size }}
          resizeMode="cover"
          accessibilityLabel={tenant?.name ? `${tenant.name} logo` : 'Workspace logo'}
          onError={() => setImageFailed(true)}
        />
      </View>
    );
  }

  const accent = tenant?.theme?.accent ?? COLORS.neutralBorder;
  const accentHover = tenant?.theme?.accentHover ?? COLORS.textMuted;
  const variant = tenant?.logoVariant ?? 'hex';
  const isNeutral = !tenant;

  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      accessibilityLabel={tenant?.name ? `${tenant.name} logo` : 'Workspace emblem'}
    >
      <Rect width="36" height="36" rx="10" fill={isNeutral ? COLORS.surfaceSubtle : accent} />
      <Rect
        x="1"
        y="1"
        width="34"
        height="34"
        rx="9"
        stroke={isNeutral ? COLORS.border : '#FFFFFF'}
        strokeOpacity={isNeutral ? 1 : 0.18}
        strokeWidth="1.2"
      />
      {variant === 'prism' ? (
        <G>
          <Path
            d="M18 8L27 24.5H9L18 8Z"
            stroke={isNeutral ? COLORS.textMuted : '#FFFFFF'}
            strokeWidth="2.1"
            strokeLinejoin="round"
            fill={isNeutral ? COLORS.borderLight : accentHover}
            fillOpacity={isNeutral ? 0.6 : 0.45}
          />
          <Path d="M18 14L22 22H14L18 14Z" fill={isNeutral ? COLORS.textMuted : '#FFFFFF'} />
        </G>
      ) : variant === 'orbit' ? (
        <G>
          <Circle
            cx="18"
            cy="18"
            r="7.5"
            stroke={isNeutral ? COLORS.textMuted : '#FFFFFF'}
            strokeWidth="2.1"
          />
          <Ellipse
            cx="18"
            cy="18"
            rx="11"
            ry="4.5"
            transform="rotate(-28 18 18)"
            stroke={isNeutral ? COLORS.textMuted : '#FFFFFF'}
            strokeOpacity={isNeutral ? 0.7 : 0.85}
            strokeWidth="1.7"
          />
          <Circle cx="18" cy="18" r="2.8" fill={isNeutral ? COLORS.textMuted : '#FFFFFF'} />
        </G>
      ) : (
        <G>
          <Path
            d="M18 7.5L26.5 12.4V22.2L18 27.1L9.5 22.2V12.4L18 7.5Z"
            stroke={isNeutral ? COLORS.textMuted : '#FFFFFF'}
            strokeWidth="2.1"
            fill={isNeutral ? COLORS.borderLight : accentHover}
            fillOpacity={isNeutral ? 0.6 : 0.4}
          />
          <Circle cx="18" cy="17.3" r="3.2" fill={isNeutral ? COLORS.textMuted : '#FFFFFF'} />
        </G>
      )}
    </Svg>
  );
};

const styles = StyleSheet.create({
  imageFrame: {
    overflow: 'hidden',
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
});
