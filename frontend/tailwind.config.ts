import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          deep: '#101D36',
          dark: '#14243A',
        },
        everwise: {
          teal: '#12BFA5',
          emerald: '#16A875',
          mint: '#E6FFF6',
          bg: '#F5F7FA',
          text: '#172033',
          muted: '#64748B',
          border: '#E2E8F0',
          warning: '#F59E0B',
          error: '#EF4444',
        },
      },
      fontFamily: {
        display: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', 'sans-serif'],
        sans: ['Inter', '"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};

export default config;
