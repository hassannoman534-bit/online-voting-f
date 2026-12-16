const mongoose = require('mongoose');

const voteSchema = new mongoose.Schema(
  {
    poll: { type: mongoose.Schema.Types.ObjectId, ref: 'Poll', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    optionId: { type: mongoose.Schema.Types.ObjectId, required: true }
  },
  { timestamps: true }
);

// One vote per user per poll - enforced by the database, not just by application code.
voteSchema.index({ poll: 1, user: 1 }, { unique: true });
voteSchema.index({ poll: 1, optionId: 1 });
voteSchema.index({ createdAt: 1 });

module.exports = mongoose.model('Vote', voteSchema);
