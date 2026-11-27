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
        accentDim: '#0891b2',
        accentLight: '#67e8f9',
        danger: '#f43f5e',
        success: '#10b981',
        warn: '#f59e0b',
        cyber: {
          bg: '#080b10',
          card: '#0e131b',
          elevated: '#141b26',
          border: '#1e2736',
          neon: '#22d3ee',
          purple: '#7c3aed',
          pink: '#ec4899',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        display: ['Space Grotesk', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['IBM Plex Mono', 'ui-monospace', 'monospace'],
      },
    },
  },
  plugins: [],
}
