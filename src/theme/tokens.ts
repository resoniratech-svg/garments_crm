export const COLORS = {
  // Neutral / Slate palette matching web tailwind.config.js & index.css
  background: '#F8FAFC',
  surface: '#FFFFFF',
  surfaceSubtle: '#F1F5F9',
  surfaceInput: '#EEF4FF',
  border: '#E2E8F0',
  borderLight: '#E8EDF4',
  borderInput: '#E0E8F5',

  // Navy accents
  navy950: '#070D19',
  navy900: '#0B132B',
  navy850: '#0F172A',
  navy800: '#16203C',
  navy700: '#1E293B',

  // Text hierarchy
  textPrimary: '#0F172A',
  textHeading: '#172033',
  textSecondary: '#475569',
  textMuted: '#64748B',
  textPlaceholder: '#94A3B8',

  // Default Resonira / Company Alpha Indigo accent (overridden dynamically by TenantTheme)
  accent: '#4F46E5',
  accentLogin: '#5145E5',
  accentHover: '#4338CA',
  accentSoft: '#EEF2FF',
  accentBorder: '#C7D2FE',
  accentFg: '#3730A3',

  // Semantic status tones
  success: '#059669',
  successSoft: '#ECFDF5',
  successBorder: '#A7F3D0',
  successFg: '#065F46',

  warning: '#D97706',
  warningSoft: '#FFFBEB',
  warningBorder: '#FDE68A',
  warningFg: '#92400E',

  danger: '#E11D48',
  dangerSoft: '#FFF1F2',
  dangerBorder: '#FECDD3',
  dangerFg: '#9F1239',

  info: '#2563EB',
  infoSoft: '#EFF6FF',
  infoBorder: '#BFDBFE',
  infoFg: '#1E40AF',

  neutral: '#475569',
  neutralSoft: '#F1F5F9',
  neutralBorder: '#CBD5E1',
  neutralFg: '#334155',

  chartSlate: '#CBD5E1',
  white: '#FFFFFF',
  black: '#000000',
  overlay: 'rgba(15, 23, 42, 0.45)',
} as const;

export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const RADIUS = {
  sm: 8,
  md: 10,
  lg: 12,
  xl: 16,
  xxl: 20,
  full: 9999,
} as const;

export const FONT_SIZE = {
  xs: 12,
  sm: 13,
  base: 14,
  md: 15,
  lg: 17,
  xl: 20,
  xxl: 24,
  title: 28,
} as const;

export const SHADOWS = {
  card: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  elevated: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 4,
  },
} as const;

export type StatusTone =
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'accent'
  | 'neutral'
  | 'locked';

export function getStatusToneColors(
  tone: StatusTone,
  accent: { soft: string; border: string; fg: string } = {
    soft: COLORS.accentSoft,
    border: COLORS.accentBorder,
    fg: COLORS.accentFg,
  }
) {
  switch (tone) {
    case 'success':
      return { bg: COLORS.successSoft, border: COLORS.successBorder, fg: COLORS.successFg, dot: COLORS.success };
    case 'warning':
      return { bg: COLORS.warningSoft, border: COLORS.warningBorder, fg: COLORS.warningFg, dot: COLORS.warning };
    case 'danger':
    case 'locked':
      return { bg: COLORS.dangerSoft, border: COLORS.dangerBorder, fg: COLORS.dangerFg, dot: COLORS.danger };
    case 'info':
      return { bg: COLORS.infoSoft, border: COLORS.infoBorder, fg: COLORS.infoFg, dot: COLORS.info };
    case 'accent':
      return { bg: accent.soft, border: accent.border, fg: accent.fg, dot: accent.fg };
    default:
      return { bg: COLORS.neutralSoft, border: COLORS.neutralBorder, fg: COLORS.neutralFg, dot: COLORS.neutral };
  }
}
