import { h, uid } from '../dom.js';

/** Champ de saisie avec libellé, aide et erreur reliés par aria-describedby. */
export function field({ label, type = 'text', value = '', hint, required = false, autocomplete, inputmode, name } = {}) {
  const id = uid('f');
  const hintId = `${id}-hint`; const errId = `${id}-err`;
  const input = h('input', { id, name: name ?? id, type, value, class: 'field__input', required, autocomplete, inputmode, 'aria-describedby': hint ? hintId : null });
  const error = h('p', { id: errId, class: 'field__error', hidden: true });
  const root = h('div', { class: 'field' }, h('label', { class: 'field__label', for: id }, label), input, hint && h('p', { id: hintId, class: 'field__hint' }, hint), error);
  function setError(message) {
    if (message) {
      error.textContent = message; error.hidden = false;
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', [hint ? hintId : null, errId].filter(Boolean).join(' '));
    } else {
      error.textContent = ''; error.hidden = true;
      input.removeAttribute('aria-invalid');
      if (hint) input.setAttribute('aria-describedby', hintId); else input.removeAttribute('aria-describedby');
    }
  }
  return { root, input, setError };
}

/** Groupe de boutons radio (fieldset + legend). options : [{ value, label, lang? }] */
export function radioGroup({ legend, name, options, value, onChange }) {
  const group = uid('rg');
  const root = h('fieldset', { class: 'choices' }, h('legend', { class: 'choices__legend' }, legend),
    options.map((o) => {
      const input = h('input', { type: 'radio', name: name ?? group, value: o.value, checked: o.value === value });
      input.addEventListener('change', () => { if (input.checked) onChange?.(o.value); });
      return h('label', { class: 'choice', lang: o.lang }, input, h('span', {}, o.label));
    }));
  return { root, setValue(v) { root.querySelectorAll('input').forEach((i) => { i.checked = i.value === v; }); } };
}
