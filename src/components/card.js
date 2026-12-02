import { h } from '../dom.js';

export function card({ title, level = 2, children = [], class: cls = '' } = {}) {
  return h('section', { class: `card ${cls}`.trim() },
    title && h(`h${level}`, { class: 'card__title' }, title),
    h('div', { class: 'card__body' }, children));
}
