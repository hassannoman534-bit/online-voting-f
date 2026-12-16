(function () {
  'use strict';
  const { $, el, api, getUser, renderHeader, fmtDate, fmtDay, timeLeft, toast, confirmDialog, fieldErrors } = window.Ballot;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const dlg = $('#poll-dialog');
  const form = $('#poll-form');
  let editing = null; // poll being edited, or null when creating

  // ---------- Dashboard rendering ----------

  function renderStats(t) {
    const items = [
      ['Registered users', t.users],
      ['Total polls', t.polls],
      ['Active polls', t.active],
      ['Votes cast', t.votes],
      ['Avg. participation', t.avgParticipation + '%']
    ];
    $('#stats').replaceChildren(...items.map(([k, v]) => el('div', { class: 'card stat' }, el('div', { class: 'k' }, k), el('div', { class: 'v' }, v))));
  }

  function svg(tag, attrs, text) {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
    if (text != null) n.textContent = text;
    return n;
  }

  function renderChart(days) {
    const W = 380, H = 230, padL = 26, padB = 28, padT = 18, padR = 6;
    const max = Math.max(4, ...days.map((d) => d.votes));
    const niceMax = Math.ceil(max / 4) * 4;
    const innerW = W - padL - padR, innerH = H - padT - padB;
    const slot = innerW / days.length;
    const bw = Math.min(22, slot * 0.62);
    const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': 'Votes per day for the last 14 days' });

    for (let i = 0; i <= 4; i++) {
      const y = padT + innerH - (innerH * i) / 4;
      s.append(svg('line', { x1: padL, x2: W - padR, y1: y, y2: y }));
      s.append(svg('text', { x: padL - 6, y: y + 4, 'text-anchor': 'end' }, String((niceMax * i) / 4)));
    }
    days.forEach((d, i) => {
      const h = (d.votes / niceMax) * innerH;
      const x = padL + slot * i + (slot - bw) / 2;
      const y = padT + innerH - h;
      const rect = svg('rect', { class: 'bar-rect', x, y, width: bw, height: Math.max(h, d.votes ? 2 : 0), rx: 4 });
      rect.append(svg('title', {}, `${d.date}: ${d.votes} vote${d.votes === 1 ? '' : 's'}`));
      s.append(rect);
      if (d.votes) s.append(svg('text', { class: 'val', x: x + bw / 2, y: y - 5, 'text-anchor': 'middle' }, String(d.votes)));
      if (i % 2 === 0 || days.length < 8) {
        const dt = new Date(d.date + 'T00:00:00Z');
        s.append(svg('text', { x: x + bw / 2, y: H - 8, 'text-anchor': 'middle' }, dt.toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })));
      }
    });
    $('#chart').replaceChildren(s);
  }

  function renderParticipation(polls) {
    const box = $('#participation');
    if (!polls.length) { box.replaceChildren(el('p', { class: 'muted' }, 'No polls yet.')); return; }
    box.replaceChildren(...polls.slice(0, 6).map((p) =>
      el('div', { class: 'row' },
        el('div', { class: 'label' }, el('span', { title: p.question }, p.question), el('span', { class: 'num' }, `${p.participation}%`)),
        el('div', { class: 'bar' }, el('span', { class: 'lead', style: `width:${p.participation}%` })))));
  }

  function renderTable(polls) {
    if (!polls.length) {
      $('#table').replaceChildren(el('div', { class: 'empty' }, el('h3', {}, 'No polls yet'), el('p', {}, 'Create your first poll to get started.')));
      return;
    }
    const rows = polls.map((p) => {
      const closed = p.status === 'closed';
      const actions = el('div', { class: 'actions' },
        el('a', { class: 'btn btn-secondary btn-sm', href: '/poll.html?id=' + encodeURIComponent(p.id) }, 'View'),
        el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => openForm(p.id) }, 'Edit'),
        closed ? null : el('button', { class: 'btn btn-secondary btn-sm', type: 'button', onclick: () => closeNow(p) }, 'Close'),
        el('button', { class: 'btn btn-danger btn-sm', type: 'button', onclick: () => remove(p) }, 'Delete'));
      return el('tr', {},
        el('td', { class: 'q' }, p.question),
        el('td', { 'data-label': 'Status' }, el('span', { class: 'pill ' + (closed ? 'pill-closed' : 'pill-active') }, closed ? 'Closed' : 'Active')),
        el('td', { 'data-label': 'Votes', class: 'num' }, p.votes),
        el('td', { 'data-label': 'Participation', class: 'num' }, p.participation + '%'),
        el('td', { 'data-label': 'Closes', class: 'nw', title: fmtDate(p.closesAt) }, closed ? fmtDay(p.closesAt) : timeLeft(p.closesAt)),
        el('td', { class: 'act' }, actions));
    });
    $('#table').replaceChildren(
      el('table', { class: 't' },
        el('thead', {}, el('tr', {}, ['Poll', 'Status', 'Votes', 'Participation', 'Closes', ''].map((h) => el('th', { scope: 'col' }, h)))),
        el('tbody', {}, rows)));
  }

  async function load() {
    const data = await api('/admin/stats');
    renderStats(data.totals);
    renderChart(data.votesByDay);
    renderParticipation(data.perPoll);
    renderTable(data.perPoll);
  }

  // ---------- Actions ----------

  async function closeNow(p) {
    if (!(await confirmDialog('Close this poll now?', `Voting on "${p.question}" will stop immediately. Results stay visible.`, 'Close poll'))) return;
    try { await api(`/polls/${p.id}/close`, { method: 'POST' }); toast('Poll closed.', 'success'); await load(); }
    catch (e) { toast(e.message, 'error'); }
  }

  async function remove(p) {
    if (!(await confirmDialog('Delete this poll?', `"${p.question}" and its ${p.votes} vote(s) will be permanently deleted. This cannot be undone.`, 'Delete poll'))) return;
    try { await api(`/polls/${p.id}`, { method: 'DELETE' }); toast('Poll deleted.', 'success'); await load(); }
    catch (e) { toast(e.message, 'error'); }
  }

  // ---------- Create / edit form ----------

  const pad = (n) => String(n).padStart(2, '0');
  const toLocalInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

  function optionRow(opt) {
    const input = el('input', { class: 'input', maxlength: '100', placeholder: 'Option text', 'aria-label': 'Option text', value: opt ? opt.text : '' });
    const row = el('div', { class: 'opt-row' }, input);
    if (opt && opt.id) row.dataset.id = opt.id;
    if (opt && opt.votes) {
      row.dataset.votes = opt.votes;
      row.append(el('span', { class: 'tag' }, `${opt.votes} vote${opt.votes === 1 ? '' : 's'}`));
    } else {
      row.append(el('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': 'Remove option', onclick: () => { if ($('#p-options').children.length > 2) row.remove(); } }, 'Remove'));
    }
    return row;
  }

  async function openForm(pollId) {
    editing = null;
    fieldErrors(form, {});
    $('#poll-error').hidden = true;
    const opts = $('#p-options');
    opts.replaceChildren();

    if (pollId) {
      try {
        editing = (await api('/polls/' + pollId)).poll;
      } catch (e) { toast(e.message, 'error'); return; }
      $('#dlg-title').textContent = 'Edit poll';
      $('#p-save').textContent = 'Save changes';
      $('#p-question').value = editing.question;
      $('#p-desc').value = editing.description;
      editing.options.forEach((o) => opts.append(optionRow(o)));
      $('#p-closes').value = toLocalInput(new Date(editing.closesAt));
      $('#p-closes').removeAttribute('min');
      $('#p-closes-hint').textContent = 'Set a past time to close the poll, or a later time to extend it.';
    } else {
      $('#dlg-title').textContent = 'New poll';
      $('#p-save').textContent = 'Create poll';
      $('#p-question').value = '';
      $('#p-desc').value = '';
      opts.append(optionRow(), optionRow());
      const d = new Date(Date.now() + 7 * 24 * 3600 * 1000);
      d.setSeconds(0, 0);
      $('#p-closes').value = toLocalInput(d);
      $('#p-closes').min = toLocalInput(new Date());
      $('#p-closes-hint').textContent = 'Voting stops automatically at this time.';
    }
    dlg.showModal();
    $('#p-question').focus();
  }

  $('#new-poll').addEventListener('click', () => openForm());
  $('#p-cancel').addEventListener('click', () => dlg.close());
  $('#add-option').addEventListener('click', () => {
    if ($('#p-options').children.length >= 10) return toast('A poll can have at most 10 options.', 'error');
    const row = optionRow();
    $('#p-options').append(row);
    row.querySelector('input').focus();
  });

  function collect() {
    return {
      question: $('#p-question').value.trim(),
      description: $('#p-desc').value.trim(),
      options: [...$('#p-options').children].map((r) => ({ id: r.dataset.id, text: r.querySelector('input').value.trim() })).filter((o) => o.text),
      closesAt: $('#p-closes').value ? new Date($('#p-closes').value).toISOString() : ''
    };
  }

  function validate(v) {
    const f = {};
    if (v.question.length < 5 || v.question.length > 200) f.question = 'Question must be 5-200 characters.';
    if (v.description.length > 1000) f.description = 'Description can be at most 1000 characters.';
    if (v.options.length < 2) f.options = 'Provide at least two options.';
    else if (new Set(v.options.map((o) => o.text.toLowerCase())).size !== v.options.length) f.options = 'Options must be different from each other.';
    if (!v.closesAt) f.closesAt = 'Choose a valid closing date and time.';
    else if (!editing && new Date(v.closesAt).getTime() <= Date.now() + 60000) f.closesAt = 'Closing date must be in the future.';
    return f;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = collect();
    const local = validate(v);
    fieldErrors(form, local);
    if (Object.keys(local).length) return;

    const btn = $('#p-save');
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Saving...';
    $('#poll-error').hidden = true;
    try {
      if (editing) await api('/polls/' + editing.id, { method: 'PUT', body: v });
      else await api('/polls', { method: 'POST', body: v });
      dlg.close();
      toast(editing ? 'Poll updated.' : 'Poll created.', 'success');
      await load();
    } catch (ex) {
      fieldErrors(form, ex.fields);
      if (!ex.fields || !Object.keys(ex.fields).length) { $('#poll-error').textContent = ex.message; $('#poll-error').hidden = false; }
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  });

  // ---------- Boot ----------

  (async function init() {
    const user = await getUser();
    renderHeader(user);
    const gate = $('#gate');
    if (!user || user.role !== 'admin') {
      $('#new-poll').hidden = true;
      gate.hidden = false;
      if (!user) {
        gate.replaceChildren('Please ', el('a', { href: '/login.html?next=' + encodeURIComponent('admin.html') }, 'sign in'), ' with an administrator account to open the dashboard.');
      } else {
        gate.textContent = 'Your account does not have administrator access.';
      }
      return;
    }
    $('#dash').hidden = false;
    try { await load(); } catch (e) { toast(e.message, 'error'); }
  })();
})();
