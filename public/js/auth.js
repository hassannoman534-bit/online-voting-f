// Login and registration pages share this script.
(function () {
  'use strict';
  const { $, api, getUser, renderHeader, safeNext, fieldErrors } = window.Ballot;

  const form = $('#form');
  const isRegister = Boolean($('#name'));
  const next = safeNext(new URLSearchParams(location.search).get('next'), '/');
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  // Keep ?next= when switching between sign in and register.
  const alt = $('#alt-link');
  const nextParam = new URLSearchParams(location.search).get('next');
  if (alt && nextParam) alt.href += '?next=' + encodeURIComponent(nextParam);

  getUser().then((u) => {
    if (u) { location.replace(next); return; }
    renderHeader(null);
  });

  function validate(values) {
    const f = {};
    if (isRegister && (values.name.length < 2 || values.name.length > 60)) f.name = 'Enter your name (2-60 characters).';
    if (!EMAIL.test(values.email)) f.email = 'Enter a valid email address.';
    if (isRegister) {
      if (values.password.length < 8) f.password = 'Use at least 8 characters.';
      else if (!/[A-Za-z]/.test(values.password) || !/\d/.test(values.password)) f.password = 'Include at least one letter and one number.';
    } else if (!values.password) f.password = 'Enter your password.';
    return f;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = $('#form-error');
    errBox.hidden = true;
    const values = {
      email: $('#email').value.trim(),
      password: $('#password').value
    };
    if (isRegister) values.name = $('#name').value.trim();

    const local = validate(values);
    fieldErrors(form, local);
    if (Object.keys(local).length) return;

    const btn = $('#submit');
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Please wait...';
    try {
      await api(isRegister ? '/auth/register' : '/auth/login', { method: 'POST', body: values });
      location.href = next;
    } catch (ex) {
      fieldErrors(form, ex.fields);
      if (!ex.fields || !Object.keys(ex.fields).length || ex.status === 401 || ex.status === 429) {
        errBox.textContent = ex.message;
        errBox.hidden = false;
      }
      btn.disabled = false;
      btn.textContent = label;
    }
  });
})();
