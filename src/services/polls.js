const Vote = require('../models/Vote');

// Map<pollId, Map<optionId, count>> for the given poll ObjectIds.
async function countVotes(pollIds) {
  const result = new Map();
  if (!pollIds.length) return result;
  const rows = await Vote.aggregate([
    { $match: { poll: { $in: pollIds } } },
    { $group: { _id: { poll: '$poll', option: '$optionId' }, n: { $sum: 1 } } }
  ]);
  for (const r of rows) {
    const p = String(r._id.poll);
    if (!result.has(p)) result.set(p, new Map());
    result.get(p).set(String(r._id.option), r.n);
  }
  return result;
}

// Map<pollId, optionId> of the signed-in user's votes.
async function myVotes(pollIds, userId) {
  const result = new Map();
  if (!userId || !pollIds.length) return result;
  const votes = await Vote.find({ poll: { $in: pollIds }, user: userId }).lean();
  for (const v of votes) result.set(String(v.poll), String(v.optionId));
  return result;
}

const isClosed = (poll, now = Date.now()) => new Date(poll.closesAt).getTime() <= now;

function serialize(poll, counts, myOption) {
  const perOption = counts || new Map();
  const total = [...perOption.values()].reduce((a, b) => a + b, 0);
  const options = poll.options.map((o) => {
    const id = String(o._id);
    const votes = perOption.get(id) || 0;
    return { id, text: o.text, votes, percent: total ? Math.round((votes / total) * 1000) / 10 : 0 };
  });
  return {
    id: String(poll._id),
    question: poll.question,
    description: poll.description || '',
    options,
    totalVotes: total,
    closesAt: new Date(poll.closesAt).toISOString(),
    createdAt: poll.createdAt ? new Date(poll.createdAt).toISOString() : null,
    status: isClosed(poll) ? 'closed' : 'active',
    hasVoted: Boolean(myOption),
    myOptionId: myOption || null
  };
}

async function serializeMany(polls, user) {
  const ids = polls.map((p) => p._id);
  const [counts, mine] = await Promise.all([countVotes(ids), myVotes(ids, user && user._id)]);
  return polls.map((p) => serialize(p, counts.get(String(p._id)), mine.get(String(p._id))));
}

async function serializeOne(poll, user) {
  return (await serializeMany([poll], user))[0];
}

module.exports = { countVotes, serialize, serializeMany, serializeOne, isClosed };
