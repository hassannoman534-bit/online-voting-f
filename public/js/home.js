(function () {
  'use strict';
  const { $, el, api, getUser, renderHeader, fmtDate, timeLeft, toast } = window.Ballot;

  let status = 'active';
  let query = '';
  let timer;
  let seq = 0;

  function card(p) {
    const closed = p.status === 'closed';
    const top = el('div', { class: 'top' },
      el('span', { class: 'pill ' + (closed ? 'pill-closed' : 'pill-active') }, closed ? 'Closed' : 'Active'),
      p.hasVoted ? el('span', { class: 'pill pill-voted' }, 'You voted') : null
    );
    const leader = [...p.options].sort((a, b) => b.votes - a.votes)[0];
    const lead = p.totalVotes && leader
      ? el('div', { class: 'small muted' }, `Leading: ${leader.text} (${leader.percent}%)`)
      : el('div', { class: 'small muted' }, 'No votes yet');

    return el('a', { class: 'card poll-card', href: '/poll.html?id=' + encodeURIComponent(p.id) },
      top,
      el('h3', {}, p.question),
      p.description ? el('p', { class: 'desc' }, p.description) : null,
      lead,
      el('div', { class: 'meta' },
        el('span', {}, `${p.totalVotes} vote${p.totalVotes === 1 ? '' : 's'}`),
        el('span', { title: fmtDate(p.closesAt) }, closed ? 'Closed ' + fmtDate(p.closesAt) : timeLeft(p.closesAt))
      )
    );
  }

  async function load() {
    const list = $('#list');
    const mine = ++seq;
    list.replaceChildren(...[1, 2, 3].map(() => el('div', { class: 'skeleton', style: 'height:190px' })));
    try {
      const params = new URLSearchParams({ status });
      if (query) params.set('q', query);
      const { polls } = await api('/polls?' + params);
      if (mine !== seq) return; // a newer request superseded this one
      if (!polls.length) {
        list.replaceChildren(el('div', { class: 'empty card', style: 'grid-column: 1 / -1' },
          el('h3', {}, query ? 'No polls match your search' : status === 'active' ? 'No active polls right now' : 'Nothing here yet'),
          el('p', {}, query ? 'Try a different keyword.' : 'Check back soon.')));
        return;
      }
      list.replaceChildren(...polls.map(card));
    } catch (e) {
      if (mine !== seq) return;
      list.replaceChildren(el('div', { class: 'empty card', style: 'grid-column: 1 / -1' }, el('h3', {}, 'Could not load polls'), el('p', {}, e.message)));
      toast(e.message, 'error');
    }
  }

  document.querySelectorAll('.tab').forEach((t) =>
    t.addEventListener('click', () => {
      status = t.dataset.status;
      document.querySelectorAll('.tab').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
      load();
    })
  );
  $('#search').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => { query = e.target.value.trim(); load(); }, 250);
  });

  getUser().then(renderHeader);
  load();
})();
