import { randomBytes } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { z } from 'zod';

const client = new OAuth2Client();
const name = 'safespend_google_nonce';
const options = { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/api/auth/google' };

export function googleEnabled(req, res, next) {
  if (!req.webSession) return res.status(403).json({ message: 'Hãy đăng nhập từ web SafeSpend.' });
  if (!process.env.GOOGLE_CLIENT_ID?.trim()) return res.status(503).json({ message: 'Máy chủ chưa bật đăng nhập Google.' });
  next();
}

export function issueNonce(req, res) {
  const nonce = randomBytes(32).toString('base64url');
  res.cookie(name, nonce, { ...options, maxAge: 600_000 });
  res.json({ nonce });
}

export function googleIdentity(payload, nonce) {
  const email = payload?.email?.trim().toLowerCase();
  if (!nonce || payload?.nonce !== nonce || !payload.sub || payload.email_verified !== true ||
      !email || (!email.endsWith('@gmail.com') && !payload.hd)) return null;
  return { googleSub: payload.sub, email, name: (payload.name || email.split('@')[0]).slice(0, 100) };
}

export async function verifyGoogle(req, res, next) {
  const credential = z.string().min(1).max(8192).safeParse(req.body?.credential);
  const nonce = req.get('cookie')?.split(';').map(s => s.trim()).find(s => s.startsWith(name + '='))?.slice(name.length + 1);
  res.clearCookie(name, options);
  try {
    if (credential.success && nonce) {
      const ticket = await client.verifyIdToken({ idToken: credential.data, audience: process.env.GOOGLE_CLIENT_ID.trim() });
      req.google = googleIdentity(ticket.getPayload(), nonce);
      if (req.google) return next();
    }
  } catch {
    // Never log identity tokens or verification exceptions containing them.
  }
  res.status(401).json({ message: 'Không xác thực được Google. Hãy thử lại bằng Gmail hoặc Google Workspace.' });
}
