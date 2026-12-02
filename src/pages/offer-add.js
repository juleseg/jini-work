// Ajout manuel : le formulaire envoie tout à la fonction ingest_offer de la base (score, doublons, exclusions y sont appliqués).
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { href, navigate } from '../router.js';
import { card } from '../components/card.js';
import { button, setBusy } from '../components/button.js';
import { field } from '../components/field.js';
import { selectField, textareaField } from '../components/form.js';
import { showToast } from '../components/toast.js';
import { reportError } from '../supabase.js';
import { ingestOffer } from '../offers/api.js';
import { lbl, CONTRACT, ZONE, RESULT } from '../offers/labels.js';
import { safeUrl } from '../offers/format.js';

const CONTRACTS = ['unknown', 'cdi', 'alternance', 'cdd', 'freelance', 'internship'];
const ZONES = ['', 'idf', 'big_city', 'field_france', 'remote_fr', 'remote_eu', 'other_fr', 'outside_france'];
const LANGS = ['', 'fr', 'en', 'de', 'es', 'ko'];
const LEVELS = ['', 'A1', 'A2', 'B1', 'B1+', 'B2', 'C1', 'C2'];
const LANG_LABEL = { '': 'field.unknown', fr: 'lang.fr', en: 'lang.en', de: 'lang.de', es: 'lang.es', ko: 'lang.ko' };

export function renderOfferAdd(body) {
  const url = field({ label: t('offers.add.url'), type: 'url', required: true, inputmode: 'url', autocomplete: 'off' });
  const title = field({ label: t('field.title'), required: true });
  const company = field({ label: t('field.company'), required: true });
  const city = field({ label: t('offers.add.city') });
  const contract = selectField({ label: t('field.contract'), value: 'unknown', options: CONTRACTS.map((c) => ({ value: c, label: lbl(CONTRACT, c) })) });
  const zone = selectField({ label: t('offers.add.zone'), hint: t('offers.add.zone_hint'), value: '', options: ZONES.map((z) => ({ value: z, label: z ? lbl(ZONE, z) : t('field.unknown') })) });
  const postLang = selectField({ label: t('offers.add.offer_lang'), value: '', options: LANGS.map((l) => ({ value: l, label: t(LANG_LABEL[l]) })) });
  const frReq = selectField({ label: t('field.french'), value: '', options: LEVELS.map((l) => ({ value: l, label: l || t('field.unknown') })) });
  const expMin = field({ label: t('offers.add.exp_min'), type: 'number', inputmode: 'decimal' });
  const text = textareaField({ label: t('offers.add.description'), rows: 10 });

  const submit = button({ label: t('offers.add.submit'), variant: 'primary', type: 'submit' });
  const form = h('form', { class: 'form', novalidate: true }, url.root, title.root, company.root, city.root, contract.root, zone.root, postLang.root, frReq.root, expMin.root, text.root,
    h('div', { class: 'row' }, submit, h('a', { class: 'btn btn--secondary', href: href('/offers') }, t('action.cancel'))));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    [url, title, company, expMin].forEach((f) => f.setError(null));
    let bad = false;
    if (!url.input.value.trim() || !safeUrl(url.input.value.trim())) { url.setError(t('offers.add.error.url')); bad = true; }
    if (!title.input.value.trim()) { title.setError(t('error.required')); bad = true; }
    if (!company.input.value.trim()) { company.setError(t('error.required')); bad = true; }
    const exp = expMin.input.value.trim();
    if (exp !== '' && !(Number(exp) >= 0 && Number(exp) <= 30)) { expMin.setError(t('offers.add.error.exp')); bad = true; }
    if (bad) { form.querySelector('[aria-invalid="true"]')?.focus(); return; }
    // Seuls les champs renseignés sont transmis ; la base applique ses valeurs par défaut au reste.
    const p = { url: url.input.value.trim(), title: title.input.value.trim(), company: company.input.value.trim(), source_kind: 'other', contract_type: contract.value };
    if (city.input.value.trim()) p.city = city.input.value.trim();
    if (zone.value) p.location_zone = zone.value;
    if (postLang.value) p.offer_lang = postLang.value;
    if (frReq.value) p.fr_required = frReq.value;
    if (exp !== '') p.exp_min_years = Number(exp);
    if (text.input.value.trim()) p.description_original = text.input.value.trim();
    setBusy(submit, true);
    try {
      const r = await ingestOffer(p);
      showToast(t(RESULT[r.result] ?? RESULT.inserted), { kind: 'success' });
      if (r.offer_id) navigate(`/offers/detail?id=${r.offer_id}`); else navigate('/offers');
    } catch (err) { reportError(err); setBusy(submit, false); }
  });
  body.append(h('p', { class: 'muted' }, t('offers.add.intro')), card({ children: [form] }));
}
