(function () {
  'use strict';
  const { $, el, api, getUser, renderHeader, fmtDate, timeLeft, toast } = window.Ballot;

  const REFRESH_MS = 5000;
  const root = $('#poll');
  const id = new URLSearchParams(location.search).get('id');
  let user = null;
  let poll = null;
  let ui = null; // references to elements that get updated in place

  function pillRow(p) {
    const closed = p.status === 'closed';
    return el('div', { class: 'poll-head' },
      el('span', { class: 'pill ' + (closed ? 'pill-closed' : 'pill-active') }, closed ? 'Closed' : 'Active'),
      p.hasVoted ? el('span', { class: 'pill pill-voted' }, 'You voted') : null,
      el('span', { class: 'muted small', title: fmtDate(p.closesAt) },
        closed ? 'Closed ' + fmtDate(p.closesAt) : `${timeLeft(p.closesAt)} · closes ${fmtDate(p.closesAt)}`)
    );
  }

  // Result bars are created once and then updated in place so the bars animate smoothly.
  function buildResults(p) {
    const rows = new Map();
    const wrap = el('div', { class: 'results' });
    for (const o of p.options) {
      const pct = el('span', { class: 'pct' });
      const mine = el('span', { class: 'mine', hidden: true }, 'Your vote');
      const fill = el('span', { 'aria-hidden': 'true' });
      const votes = el('div', { class: 'votes' });
      const bar = el('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, fill);
      const row = el('div', { class: 'result-row' },
        el('div', { class: 'label' }, el('span', { class: 'text' }, o.text, mine), pct), bar, votes);
      rows.set(o.id, { pct, mine, fill, votes, bar });
      wrap.append(row);
    }
    return { wrap, rows };
  }

  function updateResults(p) {
    const max = Math.max(0, ...p.options.map((o) => o.votes));
    for (const o of p.options) {
      const r = ui.rows.get(o.id);
      if (!r) continue;
      r.pct.textContent = o.percent + '%';
      r.fill.style.width = o.percent + '%';
      r.fill.classList.toggle('lead', max > 0 && o.votes === max);
      r.votes.textContent = `${o.votes} vote${o.votes === 1 ? '' : 's'}`;
      r.mine.hidden = o.id !== p.myOptionId;
      r.bar.setAttribute('aria-valuenow', String(o.percent));
      r.bar.setAttribute('aria-label', `${o.text}: ${o.percent}%`);
    }
    ui.total.textContent = `${p.totalVotes} vote${p.totalVotes === 1 ? '' : 's'} in total`;
  }

  function voteArea(p) {
    if (p.status === 'closed') {
      return el('div', { class: 'notice' }, p.hasVoted ? 'This poll is closed. Thank you for voting.' : 'This poll is closed. Final results are shown below.');
    }
    if (p.hasVoted) {
      const mine = p.options.find((o) => o.id === p.myOptionId);
      return el('div', { class: 'notice' }, `Your vote for "${mine ? mine.text : 'your choice'}" has been recorded. Each account can vote once per poll.`);
    }
    if (!user) {
      return el('div', { class: 'notice' },
        'Sign in to vote in this poll. ',
        el('a', { href: '/login.html?next=' + encodeURIComponent('poll.html?id=' + p.id) }, 'Sign in'),
        ' or ',
        el('a', { href: '/register.html?next=' + encodeURIComponent('poll.html?id=' + p.id) }, 'create an account'), '.');
    }
    const err = el('div', { class: 'form-error', role: 'alert', hidden: true });
    const btn = el('button', { class: 'btn', type: 'submit', disabled: true }, 'Submit vote');
    const choices = el('fieldset', { class: 'choices' }, el('legend', { class: 'sr-only' }, 'Choose one option'),
      p.options.map((o) =>
        el('label', { class: 'choice' },
          el('input', { type: 'radio', name: 'option', value: o.id, onchange: () => { btn.disabled = false; } }),
          el('span', {}, o.text))));
    const form = el('form', { novalidate: true }, err, choices, btn);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const chosen = form.querySelector('input[name=option]:checked');
      if (!chosen) return;
      btn.disabled = true;
      btn.textContent = 'Submitting...';
      err.hidden = true;
      try {
        const res = await api(`/polls/${encodeURIComponent(p.id)}/vote`, { method: 'POST', body: { optionId: chosen.value } });
        toast(res.message, 'success');
        poll = res.poll;
        render();
      } catch (ex) {
        if (ex.status === 401) { location.href = '/login.html?next=' + encodeURIComponent('poll.html?id=' + p.id); return; }
        err.textContent = ex.message;
        err.hidden = false;
        btn.disabled = false;
        btn.textContent = 'Submit vote';
        if (ex.status === 409) refresh(); // already voted / closed: sync the page with the server
      }
    });
    return form;
  }

  function render() {
    const p = poll;
    const results = buildResults(p);
    const total = el('span', {});
    const live = el('span', { class: 'live' + (p.status === 'closed' ? ' off' : '') }, p.status === 'closed' ? 'Final results' : 'Live');
    ui = { rows: results.rows, total, live, status: p.status, voted: p.hasVoted };

    document.title = p.question + ' · Ballot';
    root.replaceChildren(
      el('article', { class: 'card' },
        pillRow(p),
        el('h1', {}, p.question),
        p.description ? el('p', { class: 'poll-desc' }, p.description) : null,
        el('div', { class: 'section-title' }, el('span', {}, p.status === 'closed' ? 'Final result' : p.hasVoted ? 'Your ballot' : 'Cast your vote')),
        voteArea(p),
        el('div', { class: 'section-title' }, el('span', {}, 'Results'), live),
        results.wrap,
        el('div', { class: 'small muted', style: 'margin-top:16px' }, total)
      )
    );
    updateResults(p);
  }

  async function refresh() {
    try {
      const { poll: next } = await api('/polls/' + encodeURIComponent(id));
      const structural = !ui || next.status !== ui.status || next.hasVoted !== ui.voted || next.options.length !== ui.rows.size;
      poll = next;
      if (structural) render(); else updateResults(next);
    } catch (e) {
      if (e.status === 404) showNotFound();
    }
  }

  function showNotFound() {
    clearInterval(tick);
    root.replaceChildren(el('div', { class: 'card empty' }, el('h3', {}, 'Poll not found'), el('p', {}, 'It may have been removed.'), el('a', { class: 'btn', href: '/' }, 'Browse polls')));
  }

  let tick;
  (async function init() {
    user = await getUser();
    renderHeader(user);
    if (!id) return showNotFound();
    try {
      poll = (await api('/polls/' + encodeURIComponent(id))).poll;
    } catch (e) {
      if (e.status === 404) return showNotFound();
      root.replaceChildren(el('div', { class: 'card empty' }, el('h3', {}, 'Could not load this poll'), el('p', {}, e.message)));
      return;
    }
    render();
    tick = setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  })();
})();
