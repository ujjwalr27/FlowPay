/** @type {import('next').NextConfig} */
const nextConfig = {
  // polkadot wasm packages ship CJS; this lets Next.js handle them properly
  webpack: (config) => {
    config.resolve.fallback = { fs: false, path: false, crypto: false };
    return config;
  },
};

module.exports = nextConfig;
