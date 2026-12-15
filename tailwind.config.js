/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50: 'rgb(var(--brand-50) / <alpha-value>)',
          100: 'rgb(var(--brand-100) / <alpha-value>)',
          200: 'rgb(var(--brand-200) / <alpha-value>)',
          300: 'rgb(var(--brand-300) / <alpha-value>)',
          400: 'rgb(var(--brand-400) / <alpha-value>)',
          500: 'rgb(var(--brand-500) / <alpha-value>)',
          600: 'rgb(var(--brand-600) / <alpha-value>)',
          700: 'rgb(var(--brand-700) / <alpha-value>)',
          800: 'rgb(var(--brand-800) / <alpha-value>)',
          900: 'rgb(var(--brand-900) / <alpha-value>)',
          950: 'rgb(var(--brand-950) / <alpha-value>)',
        },
        chrome: {
          950: '#090d16',
          900: '#0e131f',
          850: '#131929',
          800: '#182033',
          700: '#222c44',
          600: '#2d3a58',
        },
      },
      // Rounded throughout: tags are pills, generic boxes are soft, surfaces (cards, panels, dialogs) are softer.
      // Buttons, inputs and selects become pills via the control rule in index.css.
      borderRadius: {
        sm: 'var(--radius-tag)',
        DEFAULT: 'var(--radius-tag)',
        md: 'var(--radius-box)',
        lg: 'var(--radius-box)',
        xl: 'var(--radius-surface)',
        '2xl': 'var(--radius-surface)',
        '3xl': 'var(--radius-surface)',
      },
      boxShadow: {
        'subtle': '0 1px 3px 0 rgba(0, 0, 0, 0.05), 0 1px 2px -1px rgba(0, 0, 0, 0.05)',
        'elevated': '0 4px 20px -2px rgba(15, 23, 42, 0.08)',
        'glass': '0 4px 24px -1px rgba(15, 23, 42, 0.06)',
        'glass-hover': '0 8px 30px -2px rgba(15, 23, 42, 0.1)',
      },
      backdropBlur: {
        'xs': '2px',
      }
    },
  },
  plugins: [],
}
