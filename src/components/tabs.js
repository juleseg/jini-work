import { h, uid } from '../dom.js';

/** Onglets WAI-ARIA : flèches gauche/droite, Début/Fin, activation automatique.
 *  tabs : [{ id, label, render: () => Node }] */
export function tabs({ label, tabs: items, selected }) {
  const base = uid('tabs');
  let current = selected ?? items[0].id;
  const list = h('div', { class: 'tabs__list', role: 'tablist', 'aria-label': label });
  const panelBox = h('div', {});
  const buttons = items.map((it) => {
    const b = h('button', { type: 'button', role: 'tab', class: 'tabs__tab', id: `${base}-t-${it.id}`, 'aria-controls': `${base}-p-${it.id}` }, it.label);
    b.addEventListener('click', () => select(it.id, true));
    b.addEventListener('keydown', (e) => {
      const i = items.findIndex((x) => x.id === it.id);
      const to = { ArrowRight: (i + 1) % items.length, ArrowLeft: (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[e.key];
      if (to == null) return;
      e.preventDefault();
      select(items[to].id, true);
    });
    return b;
  });
  list.append(...buttons);
  function select(id, focus) {
    current = id;
    items.forEach((it, i) => {
      const on = it.id === id;
      buttons[i].setAttribute('aria-selected', String(on));
      buttons[i].tabIndex = on ? 0 : -1;
      if (on && focus) buttons[i].focus();
    });
    const it = items.find((x) => x.id === id);
    const panel = h('div', { class: 'tabs__panel', role: 'tabpanel', id: `${base}-p-${id}`, 'aria-labelledby': `${base}-t-${id}`, tabindex: 0 }, it.render());
    panelBox.replaceChildren(panel);
  }
  select(current, false);
  return h('div', { class: 'tabs' }, list, panelBox);
}
