import { h } from '../dom.js';
import { t } from '../i18n.js';
import { renderTopbar } from '../components/shell.js';
import { card } from '../components/card.js';
import { field } from '../components/field.js';
import { button, setBusy } from '../components/button.js';
import { signInWithEmail } from '../auth.js';
import { icon } from '../components/icons.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function renderLogin(root, { notice } = {}) {
  const email = field({ label: t('auth.email'), type: 'email', required: true, autocomplete: 'email', inputmode: 'email', name: 'email' });
  const status = h('div', { 'aria-live': 'polite' });
  const submit = button({ label: t('auth.send_link'), type: 'submit' });
  const form = h('form', { class: 'auth-form', novalidate: true }, email.root, submit);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    status.replaceChildren();
    const value = email.input.value.trim();
    if (!EMAIL_RE.test(value)) { email.setError(t('auth.error.invalid_email')); email.input.focus(); return; }
    email.setError(null);
    setBusy(submit, true, t('auth.sending'));
    let result;
    try { result = await signInWithEmail(value); } catch { result = { ok: false, key: 'auth.error.network' }; }
    setBusy(submit, false);
    if (result.ok) {
      status.replaceChildren(h('div', { class: 'notice notice--success', role: 'status' }, icon('check', 20),
        h('div', {}, h('p', {}, t('auth.link_sent')), h('p', { class: 'muted' }, t('auth.link_sent_hint')))));
    } else {
      status.replaceChildren(h('div', { class: 'notice notice--error', role: 'alert' }, icon('alert', 20), h('p', {}, t(result.key))));
    }
  });

  const noticeEl = notice && h('div', { class: `notice notice--${notice.kind}`, role: notice.kind === 'error' ? 'alert' : 'status' },
    icon(notice.kind === 'error' ? 'alert' : 'info', 20), h('p', {}, t(notice.key)));

  root.replaceChildren(h('div', { class: 'auth-wrap' },
    renderTopbar(),
    h('main', { id: 'main', class: 'auth-main', tabindex: '-1' },
      h('div', { class: 'auth-card' }, card({ title: t('auth.title'), level: 1, children: [
        h('p', { class: 'muted' }, t('auth.intro')), noticeEl, form, status] })))));
}
