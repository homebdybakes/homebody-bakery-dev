/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './frontend/index.html',
    './frontend/js/**/*.js'
  ],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'sans-serif'],
        display: ['"Playfair Display"', 'serif']
      },
      colors: {
        bakery: {
          cream: '#FAF6F0',
          oat: '#F2E9DC',
          caramel: '#C87D4B',
          cocoa: '#5C3A21',
          espresso: '#2C1B12'
        }
      }
    }
  },
  plugins: []
};
