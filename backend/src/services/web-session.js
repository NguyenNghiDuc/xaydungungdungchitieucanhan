// Only the explicitly opted-in browser client may read or set a refresh cookie.
// Native clients keep the existing JSON protocol and never consume cookies.
const name = 'safespend_refresh';
const cookieOptions = () => ({
  httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production',
  path: '/api/auth'
});
const day = 86_400_000;
export const idleWindow = 30 * day;
export const maxLifetime = 90 * day;

export function browserSession(allowedOrigins) {
  return (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    req.webSession = req.get('X-SafeSpend-Client') === 'web';
    // A custom request header forces CORS preflight. Never trust a wildcard
    // or a missing/null Origin on a cookie-authenticated mutation.
    if (req.webSession && !['GET', 'HEAD'].includes(req.method) &&
        (!req.get('origin') || req.get('origin') === 'null' || !allowedOrigins.includes(req.get('origin')))) {
      return res.status(403).json({ message: 'Địa chỉ web không được phép. Kiểm tra CORS_ORIGIN.' });
    }
    next();
  };
}

export function readRefreshCookie(req) {
  const entry = req.get('cookie')?.split(';').map(value => value.trim())
    .find(value => value.startsWith(name + '='));
  return entry?.slice(name.length + 1);
}

export function clearRefreshCookie(req, res) {
  if (req.webSession) res.clearCookie(name, cookieOptions());
}

export function sendSession(req, res, session) {
  const { expiresAt, refreshToken, ...data } = session;
  if (!req.webSession) return res.json({ ...data, refreshToken });
  res.cookie(name, refreshToken, { ...cookieOptions(), expires: expiresAt });
  return res.json(data);
}
