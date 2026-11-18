/** @type {import('next').NextConfig} */
// Security headers for every response. The Content-Security-Policy itself is set in middleware.js,
// because it carries a new random value (nonce) on every request.
const security = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

const nextConfig = {
  poweredByHeader: false,
  // Server actions only carry form fields (photos and videos upload straight to Supabase Storage),
  // so 1 MB is plenty and stops oversized requests early.
  experimental: { serverActions: { bodySizeLimit: '1mb' } },
  async headers() {
    return [{ source: '/:path*', headers: security }];
  },
};
export default nextConfig;
