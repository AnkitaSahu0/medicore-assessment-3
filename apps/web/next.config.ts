import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: process.env.VERCEL ? undefined : 'standalone',
  experimental: {
    cpus: 1,
    workerThreads: false,
  },
};

export default nextConfig;
