const express = require('express');
const Poll = require('../models/Poll');
const User = require('../models/User');
const Vote = require('../models/Vote');
const { requireAdmin } = require('../middleware/auth');
const { countVotes, isClosed } = require('../services/polls');
const { ah } = require('../utils');

const router = express.Router();

const DAYS = 14;
const dayKey = (d) => d.toISOString().slice(0, 10);

// Aggregated participation statistics only - individual ballots are never exposed.
router.get(
  '/stats',
  requireAdmin,
  ah(async (req, res) => {
    const since = new Date();
    since.setUTCHours(0, 0, 0, 0);
    since.setUTCDate(since.getUTCDate() - (DAYS - 1));

    const [eligibleVoters, polls, totalVotes, recentVotes] = await Promise.all([
      User.countDocuments({}),
      Poll.find({}).sort({ createdAt: -1 }).lean(),
      Vote.countDocuments({}),
      Vote.find({ createdAt: { $gte: since } }).lean()
    ]);
    const counts = await countVotes(polls.map((p) => p._id));

    const perPoll = polls.map((p) => {
      const perOption = counts.get(String(p._id)) || new Map();
      const votes = [...perOption.values()].reduce((a, b) => a + b, 0);
      const participation = eligibleVoters ? Math.min(100, Math.round((votes / eligibleVoters) * 1000) / 10) : 0;
      return {
        id: String(p._id),
        question: p.question,
        status: isClosed(p) ? 'closed' : 'active',
        closesAt: new Date(p.closesAt).toISOString(),
        createdAt: p.createdAt ? new Date(p.createdAt).toISOString() : null,
        optionCount: p.options.length,
        votes,
        participation
      };
    });

    const buckets = new Map();
    for (let i = 0; i < DAYS; i++) {
      const d = new Date(since);
      d.setUTCDate(since.getUTCDate() + i);
      buckets.set(dayKey(d), 0);
    }
    for (const v of recentVotes) {
      const k = dayKey(new Date(v.createdAt));
      if (buckets.has(k)) buckets.set(k, buckets.get(k) + 1);
    }

    const active = perPoll.filter((p) => p.status === 'active').length;
    const avgParticipation = perPoll.length
      ? Math.round((perPoll.reduce((a, p) => a + p.participation, 0) / perPoll.length) * 10) / 10
      : 0;

    res.json({
      totals: {
        users: eligibleVoters,
        polls: perPoll.length,
        active,
        closed: perPoll.length - active,
        votes: totalVotes,
        avgParticipation
      },
      perPoll,
      votesByDay: [...buckets].map(([date, votes]) => ({ date, votes }))
    });
  })
);

module.exports = router;
