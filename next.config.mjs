import { withBetterStack } from '@logtail/next';


const BACKEND_URL = process.env.NEXT_API_BASE_URL || 'https://api.ptexports.com';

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
    return [
      {
        source: '/api/v1/:path*',
        destination: `${BACKEND_URL}/api/v1/:path*`,
      },
    ];
  },
};

export default withBetterStack(nextConfig);