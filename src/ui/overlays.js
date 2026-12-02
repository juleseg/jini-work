// Fenêtres de l'interface (étape 13) : ajout rapide, aide des raccourcis (« ? »), éditeur de raccourcis.
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { href } from '../router.js';
import { openModal } from '../components/modal.js';
import { icon } from '../components/icons.js';
import { button } from '../components/button.js';
import { COMMANDS, GROUPS, groupKey, keysOf, setKeys, resetKeys, prettyKeys, conflicts, chordOf, QUICK_ADD } from './commands.js';

export function openQuickAdd() {
  const { close } = openModal({
    title: t('ui.quick_add.title'),
    body: h('ul', { class: 'modal__list', 'data-testid': 'quick-add' }, QUICK_ADD.map((q) => {
      const a = h('a', { class: 'nav-link', href: href(q.path), 'data-quick': q.id }, icon('plus'), h('span', {}, t(q.labelKey)));
      a.addEventListener('click', () => close());
      return h('li', {}, a);
    })),
  });
}

export function openShortcutHelp() {
  const then = t('ui.shortcuts.then');
  const body = h('div', { class: 'keys-help', 'data-testid': 'shortcut-help' },
    h('p', { class: 'muted' }, t('ui.shortcuts.intro')),
    ...GROUPS.map((g) => {
      const rows = COMMANDS.filter((c) => c.group === g && keysOf(c));
      if (!rows.length) return null;
      return h('section', {}, h('h3', {}, t(groupKey(g))),
        h('dl', { class: 'keys-help__list' }, ...rows.flatMap((c) => [h('dt', {}, h('kbd', {}, prettyKeys(keysOf(c), then))), h('dd', {}, t(c.labelKey))])));
    }),
    h('p', {}, h('a', { href: href('/settings?section=shortcuts') }, t('ui.shortcuts.customise'))));
  openModal({ title: t('ui.shortcuts.help'), body });
}

// Touches qui servent à saisir, naviguer, activer ou copier : jamais utilisables comme raccourci.
const RESERVED = new Set(['enter', 'space', 'tab', 'escape', 'backspace', 'delete', 'home', 'end', 'pageup', 'pagedown', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright',
  'mod+a', 'mod+c', 'mod+v', 'mod+x', 'mod+f', 'mod+r', 'mod+l', 'mod+t', 'mod+w', 'mod+n', 'mod+p', 'mod+s', 'mod+shift+r', 'shift+tab', 'shift+enter', 'shift+space']);
const reserved = (chord) => RESERVED.has(chord) || /^(shift\+)?(arrow|f\d)/.test(chord) || /^alt\+/.test(chord);

/** Éditeur : chaque commande, son raccourci, « Modifier » (capture des touches), « Aucun », « Par défaut ». */
export function shortcutEditor() {
  const then = t('ui.shortcuts.then');
  const root = h('div', { class: 'keys-edit', 'data-testid': 'shortcut-editor' });
  const warn = h('p', { class: 'field__error', role: 'alert', hidden: true, 'data-testid': 'shortcut-conflicts' });
  function paint() {
    const cf = conflicts();
    warn.hidden = !cf.length;
    warn.textContent = cf.length ? t('ui.shortcuts.conflict', { keys: cf.map(([, , k]) => prettyKeys(k, then)).join(', ') }) : '';
    root.replaceChildren(warn, h('table', { class: 'keys-edit__table' },
      h('caption', { class: 'sr-only' }, t('ui.shortcuts.title')),
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('ui.shortcuts.command')), h('th', { scope: 'col' }, t('ui.shortcuts.keys')), h('th', { scope: 'col' }, h('span', { class: 'sr-only' }, t('ui.shortcuts.actions'))))),
      h('tbody', {}, COMMANDS.map((c) => {
        const k = keysOf(c);
        const edit = button({ label: t('ui.shortcuts.change'), variant: 'secondary', size: 'sm', extra: { 'data-shortcut-edit': c.id }, onClick: () => capture(c, edit) });
        const none = button({ label: t('ui.shortcuts.none'), variant: 'ghost', size: 'sm', extra: { 'data-shortcut-none': c.id }, onClick: () => { setKeys(c.id, ''); paint(); } });
        return h('tr', { 'data-command': c.id }, h('th', { scope: 'row' }, t(c.labelKey)), h('td', {}, k ? h('kbd', {}, prettyKeys(k, then)) : h('span', { class: 'muted' }, t('ui.shortcuts.unset'))), h('td', {}, h('div', { class: 'row' }, edit, none)));
      }))),
    h('div', { class: 'row' }, button({ label: t('ui.shortcuts.reset'), variant: 'secondary', size: 'sm', extra: { 'data-action': 'reset-shortcuts' }, onClick: () => { resetKeys(); paint(); } })));
  }
  // Capture : une ou deux touches (la seconde dans la seconde qui suit), Échap annule.
  function capture(cmd, btn) {
    const out = h('p', { class: 'keys-edit__capture', 'aria-live': 'assertive' }, t('ui.shortcuts.press'));
    const { close, dialog } = openModal({ title: t('ui.shortcuts.change_for', { command: t(cmd.labelKey) }), body: out });
    let first = null; let timer = null;
    const finish = (keys) => {
      clearTimeout(timer);
      if (keys.split(' ').some(reserved)) { first = null; out.replaceChildren(t('ui.shortcuts.reserved')); return; }
      setKeys(cmd.id, keys); close(); paint(); root.querySelector(`[data-shortcut-edit="${cmd.id}"]`)?.focus();
    };
    dialog.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') return; // fermeture normale
      const ch = chordOf(e); if (!ch || e.key === 'Tab') return;
      e.preventDefault(); e.stopPropagation();
      if (reserved(ch)) { clearTimeout(timer); first = null; out.replaceChildren(t('ui.shortcuts.reserved')); return; }
      if (ch.includes('+')) { finish(ch); return; }
      if (!first) { first = ch; out.replaceChildren(prettyKeys(ch, then), ' …'); timer = setTimeout(() => finish(first), 900); }
      else finish(`${first} ${ch}`);
    });
    void btn;
  }
  paint();
  return root;
}
