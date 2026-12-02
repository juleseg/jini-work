import { h, uid } from '../dom.js';

function wrap(label, control, id, hint) {
  const hintId = `${id}-hint`; const errId = `${id}-err`;
  const error = h('p', { id: errId, class: 'field__error', hidden: true });
  if (hint) control.setAttribute('aria-describedby', hintId);
  const root = h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, label), control, hint && h('p', { id: hintId, class: 'field__hint' }, hint), error);
  function setError(message) {
    error.textContent = message ?? ''; error.hidden = !message;
    if (message) { control.setAttribute('aria-invalid', 'true'); control.setAttribute('aria-describedby', [hint ? hintId : null, errId].filter(Boolean).join(' ')); }
    else { control.removeAttribute('aria-invalid'); if (hint) control.setAttribute('aria-describedby', hintId); else control.removeAttribute('aria-describedby'); }
  }
  return { root, setError };
}

/** Liste déroulante. options : [{ value, label }] */
export function selectField({ label, options, value = '', hint, name, onChange }) {
  const id = uid('f');
  const select = h('select', { id, name: name ?? id, class: 'field__input' }, options.map((o) => h('option', { value: o.value, selected: o.value === value }, o.label)));
  if (onChange) select.addEventListener('change', () => onChange(select.value));
  return { ...wrap(label, select, id, hint), select, get value() { return select.value; } };
}

export function textareaField({ label, value = '', hint, name, rows = 6, lang }) {
  const id = uid('f');
  const input = h('textarea', { id, name: name ?? id, class: 'field__input field__input--area', rows, lang });
  input.value = value;
  return { ...wrap(label, input, id, hint), input };
}

/** Cases à cocher (fieldset). Retourne la liste des valeurs cochées. */
export function checkGroup({ legend, options, values = [], onChange }) {
  const boxes = options.map((o) => {
    const input = h('input', { type: 'checkbox', value: o.value, checked: values.includes(o.value) });
    return { input, el: h('label', { class: 'choice choice--compact' }, input, h('span', {}, o.label)) };
  });
  const get = () => boxes.filter((b) => b.input.checked).map((b) => b.input.value);
  boxes.forEach((b) => b.input.addEventListener('change', () => onChange?.(get())));
  const root = h('fieldset', { class: 'choices choices--inline' }, h('legend', { class: 'choices__legend' }, legend), boxes.map((b) => b.el));
  return { root, getValues: get };
}
