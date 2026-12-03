import type { Config } from 'tailwindcss';

export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#eef6ff', 100: '#d9eaff', 200: '#bcdaff', 300: '#8ec3ff', 400: '#59a2ff', 500: '#337dfc', 600: '#1d5ef1', 700: '#1649de', 800: '#183db4', 900: '#1a378d', 950: '#152456' },
        ink: { 900: '#0b1324', 800: '#111c33', 700: '#1b2945' },
      },
      fontFamily: { sans: ['ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Inter', 'Helvetica Neue', 'Arial', 'sans-serif'] },
      boxShadow: { card: '0 1px 2px rgba(16,24,40,.04), 0 1px 3px rgba(16,24,40,.06)', lift: '0 10px 30px -12px rgba(16,24,40,.25)' },
    },
  },
  plugins: [],
} satisfies Config;
