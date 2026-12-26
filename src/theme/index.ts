import { COLORS, FONT_SIZE, RADIUS, SHADOWS, SPACING, getStatusToneColors } from './tokens';
import type { StatusTone } from './tokens';

export { COLORS, FONT_SIZE, RADIUS, SHADOWS, SPACING, getStatusToneColors };
export type { StatusTone };

export const theme = {
  colors: COLORS,
  spacing: SPACING,
  radius: RADIUS,
  fontSize: FONT_SIZE,
  shadows: SHADOWS,
};

export type AppTheme = typeof theme;
