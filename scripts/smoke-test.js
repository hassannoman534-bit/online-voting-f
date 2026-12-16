// End-to-end API check against a RUNNING server (start it first: npm start).
//   npm test
//   BASE_URL=http://localhost:4000 ADMIN_EMAIL=... ADMIN_PASSWORD=... npm test
// Needs the admin account (created automatically on server start) and Node 18+.
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@ballot.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@12345';

let passed = 0;
let failed = 0;

class Client {
  constructor() { this.cookie = ''; }
  async call(method, path, body) {
    const res = await fetch(BASE + '/api' + path, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const c of set) {
      const pair = c.split(';')[0];
      if (pair.endsWith('=')) this.cookie = '';
      else this.cookie = pair;
    }
    let data = {};
    try { data = await res.json(); } catch (_) { /* no body */ }
    return { status: res.status, data };
  }
}

function check(name, cond, extra) {
  if (cond) { passed++; console.log('  ok   ' + name); }
  else { failed++; console.log('  FAIL ' + name + (extra ? '  -> ' + JSON.stringify(extra) : '')); }
}

(async () => {
  const stamp = Date.now();
  const admin = new Client();
  const alice = new Client();
  const bob = new Client();
  const anon = new Client();

  console.log('Authentication');
  let r = await admin.call('POST', '/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  check('admin can sign in', r.status === 200 && r.data.user && r.data.user.role === 'admin', r);
  r = await anon.call('POST', '/auth/login', { email: ADMIN_EMAIL, password: 'wrong-password-1' });
  check('wrong password is rejected', r.status === 401, r);
  r = await alice.call('POST', '/auth/register', { name: 'Alice Test', email: `alice${stamp}@example.com`, password: 'short' });
  check('weak password is rejected by validation', r.status === 400 && r.data.fields && r.data.fields.password, r);
  r = await alice.call('POST', '/auth/register', { name: 'Alice Test', email: `alice${stamp}@example.com`, password: 'Passw0rd!x' });
  check('user can register', r.status === 201 && r.data.user.role === 'user', r);
  r = await alice.call('POST', '/auth/register', { name: 'Alice Again', email: `alice${stamp}@example.com`, password: 'Passw0rd!x' });
  check('duplicate email is rejected', r.status === 409, r);
  r = await bob.call('POST', '/auth/register', { name: 'Bob Test', email: `bob${stamp}@example.com`, password: 'Passw0rd!x' });
  check('second user can register', r.status === 201, r);
  r = await alice.call('GET', '/auth/me');
  check('session cookie identifies the user', r.data.user && r.data.user.name === 'Alice Test', r);

  console.log('Poll management (admin only)');
  const future = new Date(Date.now() + 2 * 24 * 3600 * 1000).toISOString();
  const body = { question: `Smoke test poll ${stamp}?`, description: 'Created by the smoke test.', options: ['Alpha', 'Beta', 'Gamma'], closesAt: future };
  r = await alice.call('POST', '/polls', body);
  check('normal user cannot create a poll (403)', r.status === 403, r);
  r = await anon.call('POST', '/polls', body);
  check('anonymous user cannot create a poll (401)', r.status === 401, r);
  r = await admin.call('POST', '/polls', { ...body, options: ['Only one'] });
  check('poll needs at least two options', r.status === 400, r);
  r = await admin.call('POST', '/polls', { ...body, closesAt: new Date(Date.now() - 1000).toISOString() });
  check('closing date in the past is rejected', r.status === 400 && r.data.fields.closesAt, r);
  r = await admin.call('POST', '/polls', body);
  check('admin can create a poll', r.status === 201 && r.data.poll.options.length === 3, r);
  const poll = r.data.poll;

  r = await anon.call('GET', '/polls?status=active');
  check('anyone can list active polls', r.status === 200 && r.data.polls.some((p) => p.id === poll.id), r.status);

  console.log('Voting rules');
  const [alpha, beta] = poll.options;
  r = await anon.call('POST', `/polls/${poll.id}/vote`, { optionId: alpha.id });
  check('anonymous user cannot vote (401)', r.status === 401, r);
  r = await alice.call('POST', `/polls/${poll.id}/vote`, { optionId: 'not-an-id' });
  check('invalid option is rejected', r.status === 400, r);
  r = await alice.call('POST', `/polls/${poll.id}/vote`, { optionId: alpha.id });
  check('authenticated user can vote', r.status === 201 && r.data.poll.hasVoted, r);
  r = await alice.call('POST', `/polls/${poll.id}/vote`, { optionId: beta.id });
  check('second vote by the same user is rejected (409)', r.status === 409, r);
  r = await Promise.all([1, 2, 3].map(() => bob.call('POST', `/polls/${poll.id}/vote`, { optionId: beta.id })));
  check('simultaneous duplicate votes: exactly one is accepted', r.filter((x) => x.status === 201).length === 1, r.map((x) => x.status));
  r = await anon.call('GET', `/polls/${poll.id}`);
  const counts = Object.fromEntries(r.data.poll.options.map((o) => [o.text, o.votes]));
  check('results show correct live counts', counts.Alpha === 1 && counts.Beta === 1 && counts.Gamma === 0 && r.data.poll.totalVotes === 2, counts);
  check('percentages add up', r.data.poll.options.reduce((a, o) => a + o.percent, 0) === 100, r.data.poll.options);

  console.log('Editing and closing');
  r = await admin.call('PUT', `/polls/${poll.id}`, { ...body, options: [{ id: alpha.id, text: 'Alpha' }, { id: poll.options[2].id, text: 'Gamma' }] });
  check('cannot remove an option that already has votes', r.status === 400 && r.data.fields.options, r);
  r = await admin.call('PUT', `/polls/${poll.id}`, { ...body, question: `Edited smoke test ${stamp}?`, options: [{ id: alpha.id, text: 'Alpha+' }, { id: beta.id, text: 'Beta' }, { id: poll.options[2].id, text: 'Gamma' }, { text: 'Delta' }] });
  check('admin can edit question and options, votes are kept', r.status === 200 && r.data.poll.options.length === 4 && r.data.poll.totalVotes === 2, r);
  r = await admin.call('POST', `/polls/${poll.id}/close`);
  check('admin can close a poll', r.status === 200 && r.data.poll.status === 'closed', r);
  const carol = new Client();
  await carol.call('POST', '/auth/register', { name: 'Carol Test', email: `carol${stamp}@example.com`, password: 'Passw0rd!x' });
  r = await carol.call('POST', `/polls/${poll.id}/vote`, { optionId: alpha.id });
  check('voting after the closing time is rejected (409)', r.status === 409, r);

  console.log('Admin statistics');
  r = await alice.call('GET', '/admin/stats');
  check('normal user cannot read statistics (403)', r.status === 403, r);
  r = await admin.call('GET', '/admin/stats');
  check('admin can read statistics', r.status === 200 && r.data.totals.votes >= 2 && r.data.votesByDay.length === 14, r.data && r.data.totals);

  console.log('Cleanup');
  r = await alice.call('DELETE', `/polls/${poll.id}`);
  check('normal user cannot delete a poll (403)', r.status === 403, r);
  r = await admin.call('DELETE', `/polls/${poll.id}`);
  check('admin can delete a poll', r.status === 200, r);
  r = await anon.call('GET', `/polls/${poll.id}`);
  check('deleted poll returns 404', r.status === 404, r);

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error('Test run crashed:', e.message, '\nIs the server running at ' + BASE + '?');
  process.exit(1);
});
