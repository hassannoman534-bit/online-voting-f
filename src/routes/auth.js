const express = require('express');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const config = require('../config');
const User = require('../models/User');
const { issueSession, clearSession, publicUser } = require('../middleware/auth');
const { ah, clean, validateRegistration } = require('../utils');

const router = express.Router();

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.authRateLimit,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts. Please try again in a few minutes.' }
});

router.post(
  '/register',
  limiter,
  ah(async (req, res) => {
    const { value, fields } = validateRegistration(req.body || {});
    if (Object.keys(fields).length) return res.status(400).json({ error: 'Please fix the highlighted fields.', fields });

    if (await User.findOne({ email: value.email })) {
      return res.status(409).json({ error: 'An account with this email already exists.', fields: { email: 'Already registered.' } });
    }

    const passwordHash = await bcrypt.hash(value.password, 10);
    let user;
    try {
      user = await User.create({ name: value.name, email: value.email, passwordHash, role: 'user' });
    } catch (err) {
      if (err && err.code === 11000) {
        return res.status(409).json({ error: 'An account with this email already exists.', fields: { email: 'Already registered.' } });
      }
      throw err;
    }
    issueSession(res, user);
    res.status(201).json({ user: publicUser(user) });
  })
);

router.post(
  '/login',
  limiter,
  ah(async (req, res) => {
    const email = clean((req.body || {}).email).toLowerCase();
    const password = typeof (req.body || {}).password === 'string' ? req.body.password : '';
    if (!email || !password) return res.status(400).json({ error: 'Enter your email and password.' });

    const user = await User.findOne({ email });
    const ok = user ? await bcrypt.compare(password, user.passwordHash) : false;
    if (!ok) return res.status(401).json({ error: 'Incorrect email or password.' });

    issueSession(res, user);
    res.json({ user: publicUser(user) });
  })
);

router.post('/logout', (req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

// Always 200 so the front end can check session state without console errors.
router.get('/me', (req, res) => {
  res.json({ user: req.user ? publicUser(req.user) : null });
});

module.exports = router;
