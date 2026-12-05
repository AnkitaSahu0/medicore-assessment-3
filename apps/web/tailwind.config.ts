import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        canvas: '#F6F4EF',
        surface: '#FFFFFF',
        surfaceMuted: '#EFECE5',
        ink: '#132220',
        inkMuted: '#4E5E5A',
        borderHair: '#DEDAD0',
        forest: {
          900: '#0F2A26',
          800: '#163B35',
          700: '#1D5249',
          600: '#246A5E',
          100: '#E3EFEA',
          50: '#F1F7F4',
        },
        terracotta: {
          600: '#B8502E',
          500: '#CE603B',
          100: '#FCECE6',
        },
        amberClinic: {
          600: '#B4690E',
          100: '#FEF3DC',
        },
      },
      fontFamily: {
        serif: ['var(--font-serif)', 'Georgia', 'serif'],
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'monospace'],
      },
      boxShadow: {
        soft: '0 1px 2px rgba(15, 42, 38, 0.04), 0 8px 24px -12px rgba(15, 42, 38, 0.08)',
        card: '0 1px 3px rgba(15, 42, 38, 0.05)',
      },
    },
  },
  plugins: [],
};

export default config;
