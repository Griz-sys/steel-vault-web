import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable standalone output for Docker optimization
  output: 'standalone',
  webpack: (config) => {
    config.resolve.alias['@'] = path.resolve(__dirname, 'src');
    return config;
  },
  async rewrites() {
    const origin = process.env.NEXT_PUBLIC_API_ORIGIN;
    const isDev = process.env.NODE_ENV === 'development';
    if (isDev && origin) {
      const trimmed = origin.endsWith('/') ? origin.slice(0, -1) : origin;
      return [
        // Do NOT proxy NextAuth endpoints; they must be handled locally to keep cookies/session valid
        {
          source: '/api/auth/:path*',
          destination: '/api/auth/:path*',
        },
        // Proxy all other API routes to the configured origin for local dev
        {
          source: '/api/:path*',
          destination: `${trimmed}/api/:path*`,
        },
      ];
    }
    return [];
  },
};

export default nextConfig;
