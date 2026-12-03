/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Cormorant Garamond"', 'Georgia', 'serif'],
        sans: ['"Plus Jakarta Sans"', 'system-ui', '-apple-system', 'sans-serif'],
      },
      colors: {
        ivory: '#FAF8F5',
        espresso: '#1C1917',
        terracotta: '#9A3412',
        saffron: '#B45309',
        sage: '#3F6212',
        stoneborder: '#E7E2DA',
      },
    },
  },
  plugins: [],
};
