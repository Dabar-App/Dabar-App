/** @type {import('next').NextConfig} */
const nextConfig = {
  // The Word Together app itself is the static page in /public (index.html + data files).
  async rewrites() {
    return { beforeFiles: [{ source: '/', destination: '/index.html' }] };
  },
  async headers() {
    return [
      { source: '/:file(bible-web|bible-kjv|xrefs|map-land|paras).json', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }] },
      { source: '/:dir(cm|ow)/:file*', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }] },
      // The service worker must always be re-checked so app updates reach installed users.
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }, { key: 'Service-Worker-Allowed', value: '/' }] },
      { source: '/manifest.webmanifest', headers: [{ key: 'Content-Type', value: 'application/manifest+json' }] },
    ];
  },
};
export default nextConfig;
