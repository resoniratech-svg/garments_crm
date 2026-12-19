/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter"', 'system-ui', '-apple-system', '"Segoe UI"', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      fontSize: {
        xs: ['0.8125rem', { lineHeight: '1.45' }],
        sm: ['0.875rem', { lineHeight: '1.5' }],
        base: ['0.9375rem', { lineHeight: '1.55' }],
        lg: ['1.125rem', { lineHeight: '1.35' }],
        xl: ['1.25rem', { lineHeight: '1.3' }],
        '2xl': ['1.625rem', { lineHeight: '1.25' }],
      },
      colors: {
        navy: {
          950: '#070D19',
          900: '#0B132B',
          850: '#0F172A',
          800: '#16203C',
          700: '#1E293B',
        },
        accent: {
          DEFAULT: 'var(--tenant-accent, #4F46E5)',
          hover: 'var(--tenant-accent-hover, #4338CA)',
          soft: 'var(--tenant-accent-soft, #EEF2FF)',
          border: 'var(--tenant-accent-border, #C7D2FE)',
          fg: 'var(--tenant-accent-fg, #3730A3)',
        },
        surface: {
          DEFAULT: '#FFFFFF',
          muted: '#F8FAFC',
          subtle: '#F1F5F9',
        },
      },
      boxShadow: {
        card: '0 1px 2px 0 rgba(15, 23, 42, 0.04), 0 1px 3px 0 rgba(15, 23, 42, 0.03)',
        elevated: '0 10px 25px -5px rgba(15, 23, 42, 0.08), 0 4px 10px -4px rgba(15, 23, 42, 0.04)',
      },
    },
  },
  plugins: [],
};
