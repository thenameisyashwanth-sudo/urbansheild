/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: '#0A0F1E',
        surface: '#0D1520',
        content: '#e2e8f0',
        accent: '#22d3ee',
        accentDim: '#06b6d4',
        accentLight: '#67e8f9',
        danger: '#f43f5e',
        success: '#10b981',
        warn: '#f59e0b',
        cyber: {
          bg: '#0b0e14',
          card: '#111622',
          elevated: '#171e2e',
          border: '#222b3d',
          neon: '#22d3ee',
          purple: '#8b5cf6',
          pink: '#ec4899',
        },
      },
      fontFamily: {
        sans: ['Plus Jakarta Sans', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['Plus Jakarta Sans', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
    },
  },
  plugins: [],
}
