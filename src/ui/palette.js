// Palette de commandes (Ctrl/Cmd+K) : commandes, sections et recherche dans les offres, candidatures, contacts et
// formations. Lecture seule : les listes viennent des vues de la base (déjà filtrées par la RLS), rien n'est recalculé.
import { h, uid } from '../dom.js';
import { t } from '../i18n.js';
import { navigate } from '../router.js';
import { getClient } from '../supabase.js';
import { COMMANDS, keysOf, prettyKeys, groupKey } from './commands.js';

let cache = null; let cacheAt = 0;
async function loadIndex() {
  if (cache && Date.now() - cacheAt < 60_000) return cache;
  const c = await getClient();
  const q = (table, cols) => c.from(table).select(cols).then((r) => (r.error ? [] : r.data ?? []), () => []);
  const [offers, apps, contacts, programs, tags] = await Promise.all([
    q('offers', 'id, title, company, grade, triage'), q('v_pipeline', 'id, title, company, status'),
    q('v_contacts', 'id, full_name, company, role_title, archived_at'), q('v_master_programs', 'id, school, program, status, archived_at'),
    q('v_tags', 'id, name, archived, offers, total'), // étape 13b : étiquettes (table tags) → liste des offres filtrée
  ]);
  cache = [
    ...offers.map((o) => ({ kind: 'offer', label: o.title, sub: [o.company, o.grade].filter(Boolean).join(' · '), path: `/offers/detail?id=${o.id}` })),
    ...apps.map((a) => ({ kind: 'application', label: a.title ?? '', sub: a.company ?? '', path: `/applications/detail?id=${a.id}` })),
    ...contacts.filter((x) => !x.archived_at).map((x) => ({ kind: 'contact', label: x.full_name, sub: [x.role_title, x.company].filter(Boolean).join(' · '), path: `/contacts/detail?id=${x.id}` })),
    ...programs.filter((x) => !x.archived_at).map((x) => ({ kind: 'program', label: x.program, sub: x.school ?? '', path: `/master/detail?id=${x.id}` })),
    ...tags.filter((x) => !x.archived).map((x) => ({ kind: 'tag', label: `#${x.name}`, sub: t('ui.tags.count_offers', { count: x.offers ?? 0 }), path: `/offers?tag=${encodeURIComponent(x.name)}` })),
  ].filter((x) => x.label);
  cacheAt = Date.now();
  return cache;
}
export function invalidatePaletteIndex() { cache = null; }

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
/** Score de correspondance simple : tous les mots doivent apparaître ; début de mot mieux classé. */
function score(text, words) {
  const n = norm(text); let s = 0;
  for (const w of words) { const i = n.indexOf(w); if (i < 0) return -1; s += i === 0 ? 3 : /\s/.test(n[i - 1] ?? '') ? 2 : 1; }
  return s;
}
const KIND_KEY = { offer: 'ui.palette.kind.offer', application: 'ui.palette.kind.application', contact: 'ui.palette.kind.contact', program: 'ui.palette.kind.program', tag: 'ui.palette.kind.tag' };

export function openPalette({ initial = '' } = {}) {
  if (document.querySelector('dialog.palette')) return;
  const listId = uid('pal');
  const input = h('input', { type: 'search', class: 'field__input palette__input', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': listId, 'aria-autocomplete': 'list', 'aria-label': t('ui.palette.label'), placeholder: t('ui.palette.placeholder'), autocomplete: 'off', spellcheck: 'false', 'data-testid': 'palette-input' });
  input.value = initial;
  const list = h('ul', { class: 'palette__list', role: 'listbox', id: listId, 'aria-label': t('ui.palette.results') });
  const live = h('p', { class: 'sr-only', 'aria-live': 'polite' });
  const hint = h('p', { class: 'palette__hint muted' }, t('ui.palette.hint'));
  const dialog = h('dialog', { class: 'modal palette', 'aria-label': t('ui.palette.label') }, h('div', { class: 'modal__inner' }, h('div', { class: 'palette__head' }, input), list, live, hint));
  let items = []; let active = 0; let data = [];
  const close = () => dialog.close();
  dialog.addEventListener('close', () => { dialog.remove(); document.body.classList.remove('is-modal-open'); });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
  document.body.append(dialog); document.body.classList.add('is-modal-open'); dialog.showModal(); input.focus();

  function run(it) {
    close();
    if (it.cmd) it.cmd.run(); else navigate(it.path);
  }
  function paint() {
    const words = norm(input.value).split(/\s+/).filter(Boolean);
    const cmds = COMMANDS.map((c) => ({ cmd: c, label: t(c.labelKey), sub: t(groupKey(c.group)), keys: keysOf(c) }))
      .map((x) => ({ ...x, s: words.length ? score(`${x.label} ${x.sub}`, words) : 1 })).filter((x) => x.s >= 0);
    const found = words.length ? data.map((x) => ({ ...x, s: score(`${x.label} ${x.sub}`, words) })).filter((x) => x.s >= 0) : [];
    items = [...cmds.sort((a, b) => b.s - a.s).slice(0, words.length ? 8 : 40), ...found.sort((a, b) => b.s - a.s).slice(0, 20)];
    active = Math.min(active, Math.max(0, items.length - 1));
    list.replaceChildren(...items.map((it, i) => {
      const li = h('li', { role: 'option', id: `${listId}-${i}`, class: 'palette__item', 'aria-selected': String(i === active), 'data-kind': it.cmd ? 'command' : it.kind, 'data-command': it.cmd?.id ?? null },
        h('span', { class: 'palette__label' }, it.label),
        h('span', { class: 'palette__sub muted' }, it.cmd ? it.sub : `${t(KIND_KEY[it.kind])}${it.sub ? ` · ${it.sub}` : ''}`),
        it.keys ? h('kbd', { class: 'palette__keys' }, prettyKeys(it.keys, t('ui.shortcuts.then'))) : null);
      li.addEventListener('click', () => run(it));
      li.addEventListener('mousemove', () => { if (active !== i) { active = i; mark(); } });
      return li;
    }));
    if (!items.length) list.append(h('li', { class: 'palette__empty muted', role: 'presentation' }, t('ui.palette.none')));
    mark();
    live.textContent = t('ui.palette.count', { count: items.length });
  }
  function mark() {
    [...list.querySelectorAll('[role=option]')].forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
    const cur = list.querySelector(`#${listId}-${active}`);
    if (cur) { input.setAttribute('aria-activedescendant', cur.id); cur.scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
  }
  input.addEventListener('input', () => { active = 0; paint(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % Math.max(1, items.length); mark(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + items.length) % Math.max(1, items.length); mark(); }
    else if (e.key === 'Home' && e.ctrlKey) { active = 0; mark(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (items[active]) run(items[active]); }
  });
  paint();
  loadIndex().then((d) => { data = d; if (dialog.open) paint(); }).catch(() => {});
}
