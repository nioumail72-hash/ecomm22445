/** Couleurs de la marque FAB : jaune (bolt), blanc, noir (ink), bleu (cobalt) */
module.exports = {
  content: ['./public/**/*.html', './public/**/*.js'],
  theme: {
    extend: {
      colors: {
        bolt: { DEFAULT: '#FBA92B', 50: '#FFF8EB', 100: '#FEEBC8', 200: '#FDD58F', 400: '#FCB94D', 500: '#FBA92B', 600: '#E08E0B', 700: '#B86E05' },
        cobalt: { DEFAULT: '#2563EB', 50: '#EFF4FF', 100: '#DBE6FE', 200: '#BFD3FE', 500: '#3B82F6', 600: '#2563EB', 700: '#1D4ED8', 800: '#1E40AF', 900: '#1E3A8A' },
        ink: { DEFAULT: '#0B0B0F', 900: '#0B0B0F', 800: '#16161D', 700: '#25252F', 600: '#3A3A46', 500: '#5B5B68', 400: '#8A8A96', 300: '#C4C4CC', 200: '#E4E4E9', 100: '#F1F1F4', 50: '#F8F8FA' },
      },
      fontFamily: { sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'] },
      maxWidth: { site: '1320px' },
      boxShadow: { card: '0 6px 16px -4px rgba(11,11,15,.10)', pop: '0 12px 28px -6px rgba(11,11,15,.18)' },
    },
  },
};
