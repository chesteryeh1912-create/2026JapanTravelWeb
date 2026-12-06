/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './public/index.html',
    './public/app.js',
    './public/copilot.js',
    './public/travel-book.js',
    './public/guide-data.js',
    './public/icons.js'
  ],
  safelist: [
    'grid-cols-3',
    'grid-cols-5',
    'lg:col-span-3',
    'lg:col-span-4',
    'lg:col-span-5',
    'lg:col-span-7',
    'lg:col-span-8',
    'lg:col-span-12',
    'xl:col-span-4',
    'xl:col-span-5',
    'xl:col-span-7',
    'xl:col-span-8'
  ],
  theme: {
    extend: {}
  },
  plugins: []
};
