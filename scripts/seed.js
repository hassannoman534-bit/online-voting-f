// Loads demo data: admin, 6 voters, and 4 polls (including one that has already closed).
// Usage: npm run seed            (adds demo data, keeps existing data)
//        npm run seed -- --reset (wipes users, polls and votes first)
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const config = require('../src/config');
const User = require('../src/models/User');
const Poll = require('../src/models/Poll');
const Vote = require('../src/models/Vote');

const DAY = 24 * 60 * 60 * 1000;
const VOTER_PASSWORD = 'Voter@1234';

async function upsertUser(name, email, role, password) {
  let user = await User.findOne({ email });
  if (!user) user = await User.create({ name, email, role, passwordHash: await bcrypt.hash(password, 10) });
  return user;
}

async function createPoll(admin, def, voters) {
  const exists = await Poll.findOne({ question: def.question });
  if (exists) return;
  const poll = await Poll.create({
    question: def.question,
    description: def.description,
    options: def.options.map((text) => ({ _id: new mongoose.Types.ObjectId(), text })),
    closesAt: new Date(Date.now() + def.closesInDays * DAY),
    createdBy: admin._id
  });
  // spread the demo votes over the last few days so the dashboard chart has data
  for (let i = 0; i < def.votes.length && i < voters.length; i++) {
    const when = new Date(Date.now() - (i % 5) * DAY - i * 60 * 1000);
    await Vote.collection.insertOne({
      poll: poll._id,
      user: voters[i]._id,
      optionId: poll.options[def.votes[i]]._id,
      createdAt: when,
      updatedAt: when
    });
  }
}

async function main() {
  await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 });
  if (process.argv.includes('--reset')) {
    await Promise.all([User.deleteMany({}), Poll.deleteMany({}), Vote.deleteMany({})]);
    console.log('Existing data removed.');
  }
  await Promise.all([User.init(), Poll.init(), Vote.init()]);

  const admin = await upsertUser(config.adminName, config.adminEmail, 'admin', config.adminPassword);
  const voters = [];
  for (const [i, n] of ['Ayesha Khan', 'Bilal Ahmed', 'Sara Malik', 'Usman Tariq', 'Hira Noor', 'Daniyal Shah'].entries()) {
    voters.push(await upsertUser(n, `voter${i + 1}@example.com`, 'user', VOTER_PASSWORD));
  }

  await createPoll(admin, {
    question: 'Which programming language should the campus coding club teach next semester?',
    description: 'The club runs one 8-week workshop each semester. Pick the language you would attend.',
    options: ['Python', 'JavaScript', 'Rust', 'Go'],
    closesInDays: 6,
    votes: [0, 1, 0, 0, 1, 2]
  }, voters);
  await createPoll(admin, {
    question: 'Where should the annual department trip go?',
    description: 'One-day trip, transport covered by the department fund.',
    options: ['Murree', 'Lahore Fort and Walled City', 'Khanpur Dam'],
    closesInDays: 3,
    votes: [0, 1, 1, 1]
  }, voters);
  await createPoll(admin, {
    question: 'Preferred time for the weekly project stand-up?',
    description: '',
    options: ['9:30 AM', '12:30 PM', '4:00 PM'],
    closesInDays: 12,
    votes: []
  }, voters);
  await createPoll(admin, {
    question: 'Should the library stay open until midnight during exams?',
    description: 'Results of this poll are final.',
    options: ['Yes', 'No', 'Only on weekdays'],
    closesInDays: 6,
    votes: [0, 0, 2, 0, 1, 0]
  }, voters);
  // make the last poll genuinely closed
  await Poll.updateOne({ question: 'Should the library stay open until midnight during exams?' }, { $set: { closesAt: new Date(Date.now() - 2 * DAY) } });

  console.log('\nSeed complete.');
  console.log(`  Admin : ${config.adminEmail} / ${config.adminPassword}`);
  console.log(`  Voters: voter1@example.com ... voter6@example.com / ${VOTER_PASSWORD}`);
  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
