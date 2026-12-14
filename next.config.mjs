import { withBetterStack } from '@logtail/next';


const BACKEND_URL = process.env.NEXT_API_BASE_URL;

/** @type {import('next').NextConfig} */
const nextConfig = {
  devIndicators: {
    appIsrStatus: false,
    buildActivity: false,
  },
   experimental: {
    proxyTimeout: 300000, 
  },
  async rewrites() {
    if (!BACKEND_URL) return [];
    return [
      {
        source: '/api/v1/:path*',
        // destination: 'http://127.0.0.1:8000/api/v1/:path*',
        destination: 'https://api.ptexports.com/api/v1/:path*',
        // destination: 'https://staging-api-lf.kairoxaitech.com/api/v1/:path*',
      },
    ];
  },
};

export default withBetterStack(nextConfig);
