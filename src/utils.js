// Small shared helpers: async wrapper, id check, input cleaning, validation.

const OBJECT_ID = /^[a-f\d]{24}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const isObjectId = (v) => typeof v === 'string' && OBJECT_ID.test(v);

const clean = (v) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
// Same as clean() but keeps line breaks (for descriptions).
const cleanMultiline = (v) =>
  typeof v === 'string' ? v.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim() : '';

const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function validateRegistration(body) {
  const name = clean(body.name);
  const email = clean(body.email).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';
  const fields = {};

  if (name.length < 2 || name.length > 60) fields.name = 'Enter your name (2-60 characters).';
  if (!EMAIL.test(email) || email.length > 120) fields.email = 'Enter a valid email address.';
  if (password.length < 8 || password.length > 72) fields.password = 'Use 8-72 characters.';
  else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) fields.password = 'Include at least one letter and one number.';

  return { value: { name, email, password }, fields };
}

/**
 * Validates poll create/update payloads.
 * options: array of strings or { id?, text } objects.
 */
function validatePoll(body, { requireFuture }) {
  const fields = {};
  const question = clean(body.question);
  const description = cleanMultiline(body.description);

  if (question.length < 5 || question.length > 200) fields.question = 'Question must be 5-200 characters.';
  if (description.length > 1000) fields.description = 'Description can be at most 1000 characters.';

  let options = [];
  if (!Array.isArray(body.options)) {
    fields.options = 'Provide at least two options.';
  } else {
    options = body.options
      .map((o) => (typeof o === 'string' ? { text: clean(o) } : { id: o && o.id, text: clean(o && o.text) }))
      .filter((o) => o.text.length > 0);
    if (options.length < 2) fields.options = 'Provide at least two options.';
    else if (options.length > 10) fields.options = 'A poll can have at most 10 options.';
    else if (options.some((o) => o.text.length > 100)) fields.options = 'Each option can be at most 100 characters.';
    else if (new Set(options.map((o) => o.text.toLowerCase())).size !== options.length)
      fields.options = 'Options must be different from each other.';
  }

  let closesAt = null;
  const parsed = typeof body.closesAt === 'string' || body.closesAt instanceof Date ? new Date(body.closesAt) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) {
    fields.closesAt = 'Choose a valid closing date and time.';
  } else {
    closesAt = parsed;
    const now = Date.now();
    const twoYears = 2 * 365 * 24 * 60 * 60 * 1000;
    if (requireFuture && parsed.getTime() <= now + 60 * 1000) fields.closesAt = 'Closing date must be in the future.';
    else if (parsed.getTime() > now + twoYears) fields.closesAt = 'Closing date is too far in the future (max 2 years).';
  }

  return { value: { question, description, options, closesAt }, fields };
}

module.exports = { isObjectId, clean, cleanMultiline, ah, escapeRegex, validateRegistration, validatePoll };
