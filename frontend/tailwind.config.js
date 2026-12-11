/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        dark: {
          950: '#060911',
          900: '#0B0F19',
          850: '#0E1424',
          800: '#121A2D',
          750: '#18223B',
          700: '#1E293B',
          600: '#334155',
          500: '#4B5563'
        },
        surface: {
          canvas: '#070A12',
          card: '#0D1322',
          cardHover: '#11182C',
          overlay: '#151E36',
          border: '#1E293B',
          borderLight: '#334155'
        },
        brand: {
          400: '#818CF8',
          500: '#6366F1',
          600: '#4F46E5',
          700: '#4338CA'
        },
        accent: {
          cyan: '#06B6D4',
          emerald: '#10B981',
          rose: '#F43F5E',
          amber: '#F59E0B',
          violet: '#8B5CF6'
        }
      },
      boxShadow: {
        'pro': '0 4px 20px -2px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(255, 255, 255, 0.05)',
        'pro-hover': '0 8px 30px -4px rgba(0, 0, 0, 0.7), 0 0 0 1px rgba(99, 102, 241, 0.25)',
        'glow-brand': '0 0 25px -5px rgba(99, 102, 241, 0.3)',
        'glow-emerald': '0 0 20px -5px rgba(16, 185, 129, 0.3)',
        'glow-rose': '0 0 20px -5px rgba(244, 63, 94, 0.35)',
        'glow-amber': '0 0 20px -5px rgba(245, 158, 11, 0.3)'
      }
    },
  },
  plugins: [],
}
