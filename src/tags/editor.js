// Éditeur d'étiquettes d'un élément (offre, candidature, contact) — D64, étape 13b.
// Pastilles retirables + champ d'ajout avec suggestions. Les étiquettes de l'élément sont relues dans la table avant
// toute modification (jamais depuis un cache) ; l'éditeur reste inactif tant qu'elles ne sont pas lues. Un ajout passe par
// add_tag_to_items (il n'enlève jamais rien) ; un retrait renvoie à set_item_tags la liste relue, moins l'étiquette.
// La base vérifie tout (8 étiquettes au plus, 24 caractères, minuscules) ; le message d'erreur vient du code renvoyé.
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { showToast } from '../components/toast.js';
import { reportError } from '../supabase.js';
import { loadTagIndex, tagsOf, allTags, setItemTags, addTagToItems, itemTags } from './api.js';

const ERRORS = { 22023: 'ui.tags.error_invalid', P0002: 'ui.tags.error_missing', 42501: 'ui.tags.error_denied' };
let seq = 0;

/** Chips d'affichage seules (listes, cartes). */
export function tagChips(kind, id) {
  const list = tagsOf(kind, id);
  return list.map((g) => h('span', { class: 'tag', 'data-tag': g }, `#${g}`));
}

/** Section modifiable pour une fiche. */
export function tagEditor(kind, id) {
  const uid = `tags-${++seq}`;
  const chips = h('ul', { class: 'tags__list', 'aria-label': t('ui.tags.current') });
  const input = h('input', { class: 'field__input', id: `${uid}-in`, maxlength: 24, list: `${uid}-dl`, autocomplete: 'off', 'data-tag-input': '' });
  const dl = h('datalist', { id: `${uid}-dl` });
  const status = h('p', { class: 'field__hint', id: `${uid}-hint`, 'aria-live': 'polite' }, t('ui.tags.hint'));
  input.setAttribute('aria-describedby', `${uid}-hint`);
  const addBtn = h('button', { type: 'button', class: 'btn btn--secondary btn--sm', 'data-action': 'tag-add' }, t('ui.tags.add_short'));
  let current = [];
  let busy = false;
  let ready = false;    // vrai une fois les étiquettes de l'élément lues dans la table
  let failed = false;   // lecture impossible : l'éditeur reste inactif (rien n'est écrasé à l'aveugle)
  let message = '';     // dernière annonce (ajout, retrait) ; sinon l'aide

  function paint() {
    chips.replaceChildren(...current.map((g) => h('li', { class: 'tags__item' },
      h('span', { class: 'tag', 'data-tag': g }, `#${g}`),
      h('button', { type: 'button', class: 'tags__remove', 'aria-label': t('ui.tags.remove', { name: g }), 'data-tag-remove': g, disabled: !ready || busy,
        onclick: () => remove(g) }, '×'))));
    if (ready && !current.length) chips.append(h('li', { class: 'muted tags__none' }, t('ui.tags.none')));
    dl.replaceChildren(...allTags().filter((x) => !current.includes(x)).map((x) => h('option', { value: x })));
    const full = current.length >= 8;
    input.disabled = !ready || full || busy; addBtn.disabled = !ready || full || busy;
    status.textContent = failed ? t('ui.tags.unavailable') : !ready ? t('ui.tags.loading') : full ? t('ui.tags.full') : message || t('ui.tags.hint');
  }
  async function run(fn, okText) {
    if (busy || !ready) return false;
    busy = true; paint();
    let ok = false;
    try {
      await fn();
      current = await itemTags(kind, id);
      message = okText; ok = true;
    } catch (err) {
      const key = ERRORS[String(err?.code)];
      if (key) showToast(t(key), { kind: 'error' }); else reportError(err);
      try { current = await itemTags(kind, id); } catch { /* affichage inchangé */ }
    } finally { busy = false; paint(); }
    return ok;
  }
  function remove(g) {
    run(async () => {
      const fresh = await itemTags(kind, id); // état réel de la table, pas celui affiché il y a un moment
      await setItemTags(kind, id, fresh.filter((x) => x !== g));
    }, t('ui.tags.removed', { name: g }));
  }
  async function add() {
    const v = input.value.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!v) return;
    if (current.includes(v)) { input.value = ''; return; }
    let full = false;
    const ok = await run(async () => {
      const r = await addTagToItems(kind, [id], v);
      if (r?.missing) throw Object.assign(new Error('missing'), { code: 'P0002' });
      full = !!r?.full;
    }, t('ui.tags.added_one', { name: v }));
    if (ok && full) { message = t('ui.tags.full'); paint(); }
    if (ok && !full) input.value = ''; // texte gardé si la base a refusé
  }
  addBtn.addEventListener('click', add);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });

  const root = h('section', { class: 'card tags', 'data-tags': kind, 'aria-labelledby': `${uid}-h` },
    h('div', { class: 'card__body' },
      h('h2', { class: 'card__title', id: `${uid}-h` }, t('ui.tags.title')),
      chips,
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: `${uid}-in` }, t('ui.tags.name')),
        h('div', { class: 'row tags__add' }, input, addBtn), dl, status)));
  current = [...tagsOf(kind, id)]; // affichage immédiat depuis l'index, en attendant la lecture de la table
  loadTagIndex().then(paint);
  itemTags(kind, id).then((names) => { current = names; ready = true; paint(); }, () => { failed = true; paint(); });
  paint();
  return root;
}
