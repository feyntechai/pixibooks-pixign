/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  allowedDevOrigins: [
    '*.replit.dev',
    '*.repl.co',
    '*.replit.app',
    '*.pike.replit.dev',
    '*.kirk.replit.dev',
    '*.janeway.replit.dev',
    '*.picard.replit.dev',
    '*.riker.replit.dev',
    '*.sisko.replit.dev',
    '*.worf.replit.dev',
  ],
};

export default nextConfig;
