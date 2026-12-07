export default [
  'strapi::logger',
  'strapi::errors',
  {
    name: 'strapi::security',
    config: {
      contentSecurityPolicy: {
        directives: {
          'img-src': ["'self'", 'data:', 'blob:', 'res.cloudinary.com'],
          'media-src': ["'self'", 'data:', 'blob:', 'res.cloudinary.com'],
          upgradeInsecureRequests: null,}}}
  },
  { name: 'strapi::cors', config: { origin: (process.env.FRONTEND_URL || 'http://localhost:3000').split(','), credentials: true } },
  'strapi::poweredBy',
  'strapi::query',
  { name: 'strapi::body', config: { jsonLimit: '128kb', formLimit: '32kb', textLimit: '32kb', formidable: { maxFileSize: 10 * 1024 * 1024 } } },
  'global::eden-security',
  'strapi::session',
  'strapi::favicon',
  'strapi::public',
];
