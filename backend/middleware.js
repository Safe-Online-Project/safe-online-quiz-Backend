const { timingSafeEqual } = require('node:crypto');
const { pool } = require('./db');
const { effectiveRole } = require('./domain/platform-owner');
const { isAllowedOrigin } = require('./origin-policy');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

async function authenticatedUser(req, res) {
  if (!req.session.account) throw new HttpError(401, 'Please sign in to continue.');
  if (req.authenticatedUser) return req.authenticatedUser;
  const requestedSchoolId = String(req.get('X-SafeQuiz-School') || '').trim();
  const sessionSchoolId = req.session.account.schoolId || null;
  const schoolId = requestedSchoolId || sessionSchoolId;
  const [rows] = await pool.execute(
    `SELECT u.id, u.name, u.email, u.status, u.session_version, m.role, m.school_id, s.name AS school_name,
            EXISTS (SELECT 1 FROM platform_admins pa WHERE pa.user_id = u.id) AS is_platform_admin
       FROM users u
       LEFT JOIN school_memberships m
         ON m.user_id = u.id AND m.status = 'active'
        AND (? IS NULL OR m.school_id = ?)
       LEFT JOIN schools s ON s.id = m.school_id
      WHERE u.id = ?
      ORDER BY m.created_at, m.school_id
      LIMIT 1`,
    [schoolId, schoolId, req.session.account.id]
  );
  let user = rows[0];
  if (requestedSchoolId && !user?.school_id) {
    throw new HttpError(403, 'You do not belong to the selected school.');
  }
  if (!user || user.status !== 'active' || (!user.school_id && !user.is_platform_admin)) {
    await new Promise((resolve, reject) => {
      req.session.destroy((error) => error ? reject(error) : resolve());
    });
    res.clearCookie('safequiz.sid');
    throw new HttpError(401, 'Your account is unavailable. Please sign in again.');
  }
  if (Number(req.session.account.sessionVersion || 0) !== Number(user.session_version || 0)) {
    await new Promise((resolve, reject) => {
      req.session.destroy((error) => error ? reject(error) : resolve());
    });
    res.clearCookie('safequiz.sid');
    throw new HttpError(401, 'Your session has expired. Please sign in again.');
  }
  user.role = effectiveRole(user.role, Boolean(user.is_platform_admin));
  user.schoolId = user.school_id;
  user.schoolName = user.school_name;
  req.authenticatedUser = user;
  return user;
}

function requireAuth(req, res, next) {
  authenticatedUser(req, res).then(() => next()).catch(next);
}

function requireRole(...roles) {
  return (req, res, next) => authenticatedUser(req, res)
    .then((user) => {
      if (!roles.includes(user.role)) {
        console.warn(JSON.stringify({
          event: 'authorization_denied',
          userId: user.id,
          role: user.role,
          requiredRoles: roles,
          method: req.method,
          path: `${req.baseUrl}${req.path}`
        }));
        throw new HttpError(403, 'You do not have permission to perform this action.');
      }
      next();
    })
    .catch(next);
}

function csrfProtection(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const expected = req.session.csrfToken;
  const provided = req.get('X-CSRF-Token');
  if (!expected || !provided) return next(new HttpError(403, 'Refresh the page and try again.'));
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(provided);
  if (expectedBuffer.length !== providedBuffer.length || !timingSafeEqual(expectedBuffer, providedBuffer)) {
    return next(new HttpError(403, 'Your session expired. Refresh the page and try again.'));
  }
  const origin = req.get('Origin');
  if (origin && !isAllowedOrigin(origin, `${req.protocol}://${req.get('host')}`)) {
    return next(new HttpError(403, 'Cross-site request rejected.'));
  }
  next();
}

module.exports = { HttpError, asyncRoute, csrfProtection, requireAuth, requireRole };
