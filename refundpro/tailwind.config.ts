import type { Config } from 'tailwindcss';

export default {
  darkMode: 'class',
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: { DEFAULT: '#0B1F3A', 50: '#E8EDF5', 100: '#C9D4E6', 600: '#14315C', 700: '#0F2747', 800: '#0B1F3A', 900: '#071528' },
        emerald: { DEFAULT: '#059669' },
        canvas: '#F5F7FA',
        warn: '#F59E0B',
        danger: '#DC2626',
      },
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'] },
      borderRadius: { xl: '0.875rem', '2xl': '1.125rem' },
    },
  },
  plugins: [],
} satisfies Config;
