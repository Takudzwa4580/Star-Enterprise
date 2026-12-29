/** @type {import('next').NextConfig} */
const nextConfig = {
  images: { unoptimized: true },
  // `npm run build:hosting` writes the static site Firebase Hosting serves to out/.
  ...(process.env.STATIC_EXPORT === '1' ? { output: 'export' } : {}),
};

module.exports = nextConfig;
