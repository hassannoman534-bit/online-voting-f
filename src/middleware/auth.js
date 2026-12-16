const jwt = require('jsonwebtoken');
const config = require('../config');
const User = require('../models/User');

const COOKIE = 'ballot_token';

function issueSession(res, user) {
  const token = jwt.sign({ sub: String(user._id) }, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProd,
    maxAge: config.cookieMaxAgeMs,
    path: '/'
  });
}

function clearSession(res) {
  res.clearCookie(COOKIE, { httpOnly: true, sameSite: 'lax', secure: config.isProd, path: '/' });
}

// Attaches req.user (or null). Never fails the request by itself.
async function loadUser(req, res, next) {
  req.user = null;
  const token = req.cookies && req.cookies[COOKIE];
  if (!token) return next();
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const user = await User.findById(payload.sub);
    if (user) req.user = user;
  } catch (_) {
    /* invalid or expired token: treat as signed out */
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.' });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Please sign in to continue.' });
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Administrator access required.' });
  next();
}

const publicUser = (u) => ({ id: String(u._id), name: u.name, email: u.email, role: u.role });

module.exports = { issueSession, clearSession, loadUser, requireAuth, requireAdmin, publicUser };
