const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const config = require('./config');
const app = require('./app');
const User = require('./models/User');
const Poll = require('./models/Poll');
const Vote = require('./models/Vote');

// Makes sure the administrator account exists (created once, from .env values).
async function ensureAdmin() {
  const existing = await User.findOne({ email: config.adminEmail });
  if (existing) {
    if (existing.role !== 'admin') {
      existing.role = 'admin';
      await existing.save();
    }
    return;
  }
  const passwordHash = await bcrypt.hash(config.adminPassword, 10);
  await User.create({ name: config.adminName, email: config.adminEmail, passwordHash, role: 'admin' });
  console.log(`[setup] Admin account created: ${config.adminEmail}`);
}

async function main() {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 });
  console.log('[db] Connected to MongoDB');
  await Promise.all([User.init(), Poll.init(), Vote.init()]); // build indexes (incl. unique vote index) before serving
  await ensureAdmin();

  const server = app.listen(config.port, () => {
    console.log(`[web] Ballot is running at http://localhost:${config.port}`);
  });

  const shutdown = async () => {
    server.close();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[fatal]', err.message);
  if (/ECONNREFUSED|ServerSelection/i.test(err.message)) {
    console.error('Could not reach MongoDB. Start it (or set MONGODB_URI in .env to your Atlas connection string) and retry.');
  }
  process.exit(1);
});
