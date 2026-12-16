const express = require('express');
const mongoose = require('mongoose');
const Poll = require('../models/Poll');
const Vote = require('../models/Vote');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { serializeMany, serializeOne, isClosed } = require('../services/polls');
const { ah, isObjectId, clean, escapeRegex, validatePoll } = require('../utils');

const router = express.Router();

async function findPoll(id) {
  if (!isObjectId(id)) return null;
  return Poll.findById(id);
}

// ---------- Public: list & read (voting itself requires sign-in) ----------

router.get(
  '/',
  ah(async (req, res) => {
    const status = ['active', 'closed', 'all'].includes(req.query.status) ? req.query.status : 'all';
    const q = clean(typeof req.query.q === 'string' ? req.query.q : '').slice(0, 80);
    const now = new Date();

    const filter = {};
    if (status === 'active') filter.closesAt = { $gt: now };
    if (status === 'closed') filter.closesAt = { $lte: now };
    if (q) filter.question = { $regex: escapeRegex(q), $options: 'i' };

    const sort = status === 'active' ? { closesAt: 1 } : status === 'closed' ? { closesAt: -1 } : { createdAt: -1 };
    const polls = await Poll.find(filter).sort(sort).limit(100).lean();
    res.json({ polls: await serializeMany(polls, req.user) });
  })
);

router.get(
  '/:id',
  ah(async (req, res) => {
    const poll = await findPoll(req.params.id);
    if (!poll) return res.status(404).json({ error: 'Poll not found.' });
    res.json({ poll: await serializeOne(poll, req.user) });
  })
);

// ---------- Voting: authenticated users, one vote per poll, active polls only ----------

router.post(
  '/:id/vote',
  requireAuth,
  ah(async (req, res) => {
    const poll = await findPoll(req.params.id);
    if (!poll) return res.status(404).json({ error: 'Poll not found.' });

    if (isClosed(poll)) return res.status(409).json({ error: 'This poll has closed. Voting is no longer possible.' });

    const optionId = String((req.body || {}).optionId || '');
    const option = poll.options.find((o) => String(o._id) === optionId);
    if (!option) return res.status(400).json({ error: 'Choose one of the listed options.' });

    if (await Vote.findOne({ poll: poll._id, user: req.user._id })) {
      return res.status(409).json({ error: 'You have already voted in this poll.' });
    }

    try {
      await Vote.create({ poll: poll._id, user: req.user._id, optionId: option._id });
    } catch (err) {
      // The unique (poll, user) index is the final guard against double votes (e.g. two quick clicks).
      if (err && err.code === 11000) return res.status(409).json({ error: 'You have already voted in this poll.' });
      throw err;
    }
    res.status(201).json({ message: 'Your vote has been recorded.', poll: await serializeOne(poll, req.user) });
  })
);

// ---------- Admin: create, edit, close, delete ----------

router.post(
  '/',
  requireAdmin,
  ah(async (req, res) => {
    const { value, fields } = validatePoll(req.body || {}, { requireFuture: true });
    if (Object.keys(fields).length) return res.status(400).json({ error: 'Please fix the highlighted fields.', fields });

    const poll = await Poll.create({
      question: value.question,
      description: value.description,
      options: value.options.map((o) => ({ _id: new mongoose.Types.ObjectId(), text: o.text })),
      closesAt: value.closesAt,
      createdBy: req.user._id
    });
    res.status(201).json({ poll: await serializeOne(poll, req.user) });
  })
);

router.put(
  '/:id',
  requireAdmin,
  ah(async (req, res) => {
    const poll = await findPoll(req.params.id);
    if (!poll) return res.status(404).json({ error: 'Poll not found.' });

    const { value, fields } = validatePoll(req.body || {}, { requireFuture: false });
    if (Object.keys(fields).length) return res.status(400).json({ error: 'Please fix the highlighted fields.', fields });

    // Keep existing option ids so recorded votes stay attached to the right option.
    const existing = new Map(poll.options.map((o) => [String(o._id), o]));
    const kept = new Set();
    const nextOptions = [];
    for (const o of value.options) {
      const id = o.id && existing.has(String(o.id)) && !kept.has(String(o.id)) ? String(o.id) : null;
      if (id) {
        kept.add(id);
        nextOptions.push({ _id: existing.get(id)._id, text: o.text });
      } else {
        nextOptions.push({ _id: new mongoose.Types.ObjectId(), text: o.text });
      }
    }
    for (const [id, opt] of existing) {
      if (kept.has(id)) continue;
      const votes = await Vote.countDocuments({ poll: poll._id, optionId: opt._id });
      if (votes > 0) {
        return res.status(400).json({
          error: 'Please fix the highlighted fields.',
          fields: { options: `"${opt.text}" already has ${votes} vote(s) and cannot be removed.` }
        });
      }
    }

    poll.question = value.question;
    poll.description = value.description;
    poll.options = nextOptions;
    poll.closesAt = value.closesAt;
    await poll.save();
    res.json({ poll: await serializeOne(poll, req.user) });
  })
);

router.post(
  '/:id/close',
  requireAdmin,
  ah(async (req, res) => {
    const poll = await findPoll(req.params.id);
    if (!poll) return res.status(404).json({ error: 'Poll not found.' });
    if (!isClosed(poll)) {
      poll.closesAt = new Date();
      await poll.save();
    }
    res.json({ poll: await serializeOne(poll, req.user) });
  })
);

router.delete(
  '/:id',
  requireAdmin,
  ah(async (req, res) => {
    const poll = await findPoll(req.params.id);
    if (!poll) return res.status(404).json({ error: 'Poll not found.' });
    await Vote.deleteMany({ poll: poll._id });
    await poll.deleteOne();
    res.json({ ok: true });
  })
);

module.exports = router;
