/* Shared helpers: API client, DOM builder, header, toasts, formatting. */
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);

  // Safe DOM builder: text is always set via textContent / text nodes (no HTML injection).
  function el(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
      else if (v === true) node.setAttribute(k, '');
      else node.setAttribute(k, v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return node;
  }

  async function api(path, { method = 'GET', body } = {}) {
    let res;
    try {
      res = await fetch('/api' + path, {
        method,
        credentials: 'same-origin',
        headers: body ? { 'Content-Type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined
      });
    } catch (_) {
      const e = new Error('Cannot reach the server. Check your connection and try again.');
      e.status = 0;
      throw e;
    }
    let data = {};
    try { data = await res.json(); } catch (_) { /* empty body */ }
    if (!res.ok) {
      const e = new Error(data.error || 'Something went wrong.');
      e.status = res.status;
      e.fields = data.fields || {};
      throw e;
    }
    return data;
  }

  async function getUser() {
    try { return (await api('/auth/me')).user; } catch (_) { return null; }
  }

  function toast(message, type) {
    let box = $('#toasts');
    if (!box) { box = el('div', { id: 'toasts', class: 'toasts', 'aria-live': 'polite' }); document.body.append(box); }
    const t = el('div', { class: 'toast ' + (type || ''), role: type === 'error' ? 'alert' : 'status' }, message);
    box.append(t);
    setTimeout(() => t.remove(), 4200);
  }

  const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const fmtDate = (iso) => dateFmt.format(new Date(iso));
  const fmtDay = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

  function timeLeft(iso) {
    const ms = new Date(iso).getTime() - Date.now();
    if (ms <= 0) return 'Closed';
    const m = Math.floor(ms / 60000);
    const d = Math.floor(m / 1440);
    const h = Math.floor((m % 1440) / 60);
    if (d >= 1) return `${d}d ${h}h left`;
    if (h >= 1) return `${h}h ${m % 60}m left`;
    return `${Math.max(1, m)}m left`;
  }

  // Only allow redirects back to our own pages (avoids open-redirect via ?next=).
  function safeNext(value, fallback) {
    return typeof value === 'string' && /^\/?[a-z]+\.html(\?[\w=&%-]*)?$/i.test(value)
      ? (value.startsWith('/') ? value : '/' + value)
      : fallback;
  }

  function icon(name) {
    const paths = {
      check: '<path d="M5 12.5l4.5 4.5L19 7.5" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
      menu: '<path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/>'
    };
    const wrap = document.createElement('span');
    wrap.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name]}</svg>`; // static markup only
    return wrap.firstChild;
  }

  function renderHeader(user) {
    const header = $('#site-header');
    if (!header) return;
    const here = location.pathname.replace(/\/$/, '') || '/';
    const link = (href, text) => el('a', { href, 'aria-current': here === href || (href === '/' && here === '/index.html') ? 'page' : null }, text);

    const links = el('nav', { class: 'nav-links', id: 'nav-links', 'aria-label': 'Main' }, link('/', 'Polls'));
    if (user && user.role === 'admin') links.append(link('/admin.html', 'Dashboard'));
    if (user) {
      links.append(
        el('span', { class: 'nav-user' }, user.name),
        el('button', {
          class: 'link', type: 'button',
          onclick: async () => { await api('/auth/logout', { method: 'POST' }).catch(() => {}); location.href = '/'; }
        }, 'Sign out')
      );
    } else {
      links.append(link('/login.html', 'Sign in'), el('a', { class: 'btn btn-sm', href: '/register.html' }, 'Create account'));
    }

    const burger = el('button', {
      class: 'burger', type: 'button', 'aria-label': 'Toggle menu', 'aria-expanded': 'false', 'aria-controls': 'nav-links',
      onclick: () => { const open = links.classList.toggle('open'); burger.setAttribute('aria-expanded', String(open)); }
    }, icon('menu'));

    const mark = el('span', { class: 'brand-mark' }, icon('check'));
    header.replaceChildren(el('div', { class: 'container nav' }, el('a', { class: 'brand', href: '/' }, mark, 'Ballot'), burger, links));
  }

  // Resolves true/false using the <dialog id="confirm-dialog"> element on the page.
  function confirmDialog(title, message, confirmLabel) {
    return new Promise((resolve) => {
      const dlg = $('#confirm-dialog');
      $('#confirm-title', dlg).textContent = title;
      $('#confirm-text', dlg).textContent = message;
      $('#confirm-ok', dlg).textContent = confirmLabel || 'Confirm';
      const done = (v) => { dlg.close(); resolve(v); };
      $('#confirm-ok', dlg).onclick = () => done(true);
      $('#confirm-cancel', dlg).onclick = () => done(false);
      dlg.oncancel = () => resolve(false);
      dlg.showModal();
    });
  }

  function fieldErrors(form, fields) {
    form.querySelectorAll('.field').forEach((f) => {
      const name = f.dataset.field;
      const msg = fields && fields[name];
      f.classList.toggle('invalid', Boolean(msg));
      const err = f.querySelector('.err');
      if (err) err.textContent = msg || '';
    });
  }

  window.Ballot = { $, el, api, getUser, toast, fmtDate, fmtDay, timeLeft, safeNext, renderHeader, confirmDialog, fieldErrors };
})();
