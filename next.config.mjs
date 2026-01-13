import path from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable standalone output for Docker optimization
  output: 'standalone',
  // Optimize xlsx package imports for better bundling
  experimental: {
    optimizePackageImports: ['xlsx'],
  },
  webpack: (config, { isServer }) => {
    config.resolve.alias['@'] = path.resolve(__dirname, 'src');
    
    // Fix for xlsx library in production builds (client-side)
    // xlsx library tries to use Node.js modules that don't exist in browser
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        crypto: false,
      };
    }
    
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
        // Keep job polling local to avoid mismatched DBs and 404s
        {
          source: '/api/jobs/:path*',
          destination: '/api/jobs/:path*',
        },
        // Keep packages endpoints local while developing
        {
          source: '/api/packages/:path*',
          destination: '/api/packages/:path*',
        },
        {
          source: '/api/project-packages/:path*',
          destination: '/api/project-packages/:path*',
        },
        // Keep projects local for CRUD operations
        {
          source: '/api/projects/:path*',
          destination: '/api/projects/:path*',
        },
        // Keep clients and users local for CRUD operations
        {
          source: '/api/clients/:path*',
          destination: '/api/clients/:path*',
        },
        {
          source: '/api/users/:path*',
          destination: '/api/users/:path*',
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
