const DEVELOPMENT_ORIGINS = [
  'http://127.0.0.1:5501',
  'http://localhost:5501'
];

function isAllowedOrigin(origin, requestOrigin) {
  if (origin === requestOrigin) return true;

  const configuredOrigins = process.env.CORS_ORIGINS;
  const allowedOrigins = configuredOrigins === undefined
    ? process.env.NODE_ENV === 'production' ? [] : DEVELOPMENT_ORIGINS
    : configuredOrigins.split(',').map((value) => value.trim()).filter(Boolean);

  return allowedOrigins.includes(origin);
}

module.exports = { isAllowedOrigin };
