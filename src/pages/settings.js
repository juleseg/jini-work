// Réglages (étape 13) : une page en sections (apparence, navigation et raccourcis, accueil, recherche d'emploi,
// confidentialité, données, à propos), avec un sommaire et des liens profonds (#/settings?section=…).
// Les réglages métier (filtre français, délai des contacts, objectif hebdo) restent enregistrés et contrôlés par la base.
import { h } from '../dom.js';
import { t, getLang, setLang, formatDate } from '../i18n.js';
import { href, currentQuery } from '../router.js';
import { card } from '../components/card.js';
import { radioGroup, field } from '../components/field.js';
import { button, setBusy } from '../components/button.js';
import { showToast } from '../components/toast.js';
import { openModal } from '../components/modal.js';
import { renderWithStates } from '../components/states.js';
import { badge } from '../components/badge.js';
import { loadSettings, saveSettings, recomputeScores, setContactFollowUpDefault } from '../data.js';
import { reportError, getClient } from '../supabase.js';
import { signOut, signOutEverywhere } from '../auth.js';
import { getTheme, saveTheme, setStored } from '../prefs.js';
import { prefs, get as getPref, set as setPref, ACCENTS, DENSITIES, TEXT_SCALES, APPEARANCE_KEYS, resetAppearance, syncStatus, push as pushPrefs, LOCK_MINUTES, SIGN_OUT_MINUTES } from '../ui/store.js';
import { shortcutEditor, openShortcutHelp } from '../ui/overlays.js';
import { clearAllDrafts } from '../ui/drafts.js';
import { clearActivity, resetHistory } from '../ui/history.js';
import { purgeOfflineCopy, checkForUpdate, recentErrors, canInstall, promptInstall, isInstalled, isIos } from '../ui/resilience.js';
import { DATASETS, exportDataset, exportIcs, parseCsv, importProblems, importPayload, IMPORT_COLS, downloadBackup, validateBackup, restoreBackup, undoRestore, previousPrefs } from '../ui/exports.js';
import { ingestOffer } from '../offers/api.js';
import { deadlineTitle } from '../master/actions.js';
import { APP_VERSION, BUILD_DATE } from '../version.js';
import { listTags, renameTag, archiveTag, restoreTag } from '../tags/api.js';
import { loadFilters, saveFilters } from '../offers/filters.js';

const SECTIONS = [
  ['appearance', 'ui.settings.s.appearance'], ['navigation', 'ui.settings.s.navigation'], ['search', 'ui.settings.s.search'],
  ['privacy', 'ui.settings.s.privacy'], ['data', 'ui.settings.s.data'], ['about', 'ui.settings.s.about'],
];
const ACCENT_KEYS = { navy: 'ui.accent.navy', teal: 'ui.accent.teal', plum: 'ui.accent.plum', forest: 'ui.accent.forest', graphite: 'ui.accent.graphite', rust: 'ui.accent.rust' };
const DENSITY_KEYS = { comfortable: 'ui.density.comfortable', compact: 'ui.density.compact', very_compact: 'ui.density.very_compact' };
const CONTRACTS = ['unknown', 'cdi', 'alternance', 'cdd', 'freelance', 'internship'];
const DS_KEYS = { offers: 'ui.export.ds.offers', applications: 'ui.export.ds.applications', contacts: 'ui.export.ds.contacts', programs: 'ui.export.ds.programs', deadlines: 'ui.export.ds.deadlines', stats_weekly: 'ui.export.ds.stats_weekly', stats_breakdown: 'ui.export.ds.stats_breakdown', tags: 'ui.export.ds.tags', stats_tags: 'ui.export.ds.stats_tags' };

const section = (id, titleKey, ...children) => h('section', { class: 'settings__section page__body', id: `settings-${id}`, 'aria-labelledby': `settings-${id}-h`, 'data-section': id },
  h('h2', { id: `settings-${id}-h`, tabindex: '-1' }, t(titleKey)), ...children);

// ---------- apparence ----------
function appearance() {
  const theme = radioGroup({
    legend: t('settings.theme.label'), name: 'theme', value: getTheme(),
    options: [{ value: 'light', label: t('settings.theme.light') }, { value: 'dark', label: t('settings.theme.dark') }, { value: 'system', label: t('settings.theme.system') }],
    onChange: (v) => saveTheme(v),
  });
  const accent = h('fieldset', { class: 'choices', 'data-pref': 'accent' }, h('legend', { class: 'choices__legend' }, t('ui.settings.accent')),
    h('div', { class: 'swatches' }, ACCENTS.map((a) => {
      const input = h('input', { type: 'radio', name: 'accent', value: a, checked: getPref('accent') === a });
      input.addEventListener('change', () => { if (input.checked) setPref({ accent: a }); });
      return h('label', { class: 'swatch' }, input, h('span', { class: `swatch__dot swatch__dot--${a}`, 'aria-hidden': 'true' }), h('span', {}, t(ACCENT_KEYS[a])));
    })), h('p', { class: 'field__hint' }, t('ui.settings.accent_hint')));
  const density = radioGroup({ legend: t('ui.settings.density'), name: 'density', value: getPref('density'),
    options: DENSITIES.map((d) => ({ value: d, label: t(DENSITY_KEYS[d]) })), onChange: (v) => setPref({ density: v }) });
  density.root.dataset.pref = 'density';
  const sizeId = 'text-scale';
  const size = h('select', { class: 'field__input', id: sizeId, 'data-pref': 'text-scale' }, TEXT_SCALES.map((n) => h('option', { value: String(n), selected: getPref('textScale') === n }, `${n} %`)));
  size.addEventListener('change', () => setPref({ textScale: Number(size.value) }));
  const motion = h('input', { type: 'checkbox', id: 'pref-motion', 'data-pref': 'motion', checked: getPref('motion') === 'reduce' });
  motion.addEventListener('change', () => setPref({ motion: motion.checked ? 'reduce' : 'system' }));
  const side = h('input', { type: 'checkbox', id: 'pref-sidebar', 'data-pref': 'sidebar', checked: getPref('sidebar') === 'collapsed' });
  side.addEventListener('change', () => setPref({ sidebar: side.checked ? 'collapsed' : 'expanded' }));
  const preview = h('div', { class: 'preview', 'aria-hidden': 'true' }, h('span', { class: 'btn btn--primary' }, t('ui.settings.preview_primary')), h('span', { class: 'btn btn--secondary' }, t('ui.settings.preview_secondary')),
    badge('A', 'a'), badge(t('risk.low'), 'low'), h('a', { href: '#/settings' }, t('ui.settings.preview_link')));
  const reset = button({ label: t('ui.settings.reset_appearance'), variant: 'secondary', extra: { 'data-action': 'reset-appearance' }, onClick: () => {
    const before = {}; APPEARANCE_KEYS.forEach((k) => { before[k] = getPref(k); });
    resetAppearance(); saveTheme('light'); repaintSection('appearance');
    showToast(t('ui.settings.appearance_reset'), { kind: 'info', timeout: 12000, action: { label: t('ui.settings.restore_previous'), onClick: () => { setPref(before); saveTheme(before.theme); repaintSection('appearance'); } } });
  } });
  return [
    card({ title: t('ui.settings.theme_colours'), children: [theme.root, h('p', { class: 'field__hint' }, t('settings.theme.help')), accent, h('p', { class: 'field__hint' }, t('ui.settings.preview')), preview] }),
    card({ title: t('ui.settings.layout'), children: [density.root,
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: sizeId }, t('ui.settings.text_size')), size, h('p', { class: 'field__hint' }, t('ui.settings.text_size_hint'))),
      h('label', { class: 'choice', for: 'pref-motion' }, motion, h('span', {}, t('ui.settings.reduce_motion'))),
      h('label', { class: 'choice', for: 'pref-sidebar' }, side, h('span', {}, t('ui.settings.sidebar_collapsed')))] }),
    profilesCard(),
    h('div', { class: 'row' }, reset),
  ];
}

// Profils d'affichage : un nom + l'apparence complète (thème, accent, densité, taille, animations, menu).
function profilesCard() {
  const list = h('ul', { class: 'wlist', 'data-testid': 'profiles' });
  const paint = () => {
    const ps = getPref('profiles');
    list.replaceChildren(...(ps.length ? ps.map((p, i) => {
      const use = button({ label: t('ui.profiles.apply'), variant: 'secondary', size: 'sm', extra: { 'data-profile-apply': p.name }, onClick: () => { setPref(p.appearance); if (p.appearance.theme) saveTheme(p.appearance.theme); repaintSection('appearance'); showToast(t('ui.profiles.applied', { name: p.name }), { kind: 'info' }); } });
      const del = button({ label: t('ui.profiles.delete'), variant: 'ghost', size: 'sm', extra: { 'data-profile-delete': p.name }, onClick: () => { setPref({ profiles: getPref('profiles').filter((_, j) => j !== i) }); paint(); } });
      return h('li', { class: 'wlist__item' }, h('span', {}), h('span', {}, p.name), h('span', { class: 'row' }, use, del));
    }) : [h('li', { class: 'muted' }, t('ui.profiles.none'))]));
  };
  const save = button({ label: t('ui.profiles.save_current'), variant: 'secondary', size: 'sm', extra: { 'data-action': 'save-profile' }, onClick: () => {
    const name = field({ label: t('ui.profiles.name') }); name.input.maxLength = 30;
    openModal({ title: t('ui.profiles.save_current'), body: [name.root], actions: [{ label: t('action.cancel'), variant: 'secondary', onClick: (c) => c() },
      { label: t('action.save'), variant: 'primary', extra: { 'data-action': 'confirm-save-profile' }, onClick: (c) => {
        const n = name.input.value.trim(); if (!n) { name.setError(t('ui.profiles.name_needed')); return; }
        const appearance = {}; APPEARANCE_KEYS.forEach((k) => { appearance[k] = getPref(k); });
        setPref({ profiles: [...getPref('profiles').filter((p) => p.name !== n), { name: n, appearance }].slice(-8) }); c(); paint();
      } }] });
  } });
  paint();
  return card({ title: t('ui.profiles.title'), children: [h('p', { class: 'muted' }, t('ui.profiles.help')), list, h('div', { class: 'row' }, save)] });
}

// ---------- navigation, raccourcis, accueil ----------
function navigation() {
  const help = button({ label: t('ui.shortcuts.help'), variant: 'secondary', size: 'sm', onClick: () => openShortcutHelp() });
  return [
    card({ title: t('ui.shortcuts.title'), children: [h('p', { class: 'muted' }, t('ui.shortcuts.settings_help')), h('div', { class: 'row' }, help), shortcutEditor()] }),
    card({ title: t('ui.home.title'), children: [h('p', { class: 'muted' }, t('ui.home.settings_help')), h('a', { class: 'btn btn--secondary', href: href('/') }, t('ui.home.go'))] }),
  ];
}

// ---------- recherche d'emploi (réglages en base, inchangés) ----------
function search(ctx, loaders) {
  const lang = radioGroup({
    legend: t('settings.ui_language'), name: 'ui_language', value: getLang(),
    options: [{ value: 'en', label: t('settings.language.en'), lang: 'en' }, { value: 'fr', label: t('settings.language.fr'), lang: 'fr' }],
    onChange: async (v) => {
      try { await setLang(v); } catch (err) { reportError(err); return; }
      setStored('lang', v);
      try { await saveSettings({ ui_language: v }); showToast(t('settings.saved'), { kind: 'success' }); }
      catch (err) { reportError(err, { toast: false }); showToast(t('error.settings_save'), { kind: 'error' }); }
    },
  });
  const filterBox = h('div', {});
  loaders.push(() => renderWithStates(filterBox, {
    ctx, load: loadSettings,
    render: (s) => {
      const group = radioGroup({
        legend: t('settings.french_filter.label'), name: 'french_filter_mode', value: s.french_filter_mode,
        options: [{ value: 'tolerant', label: t('settings.french_filter.tolerant') }, { value: 'strict', label: t('settings.french_filter.strict') }],
        onChange: async (v) => {
          try { await saveSettings({ french_filter_mode: v }); s.french_filter_mode = v; }
          catch (err) { group.setValue(s.french_filter_mode); const info = reportError(err, { toast: false }); showToast(t(info.kind === 'rls' ? 'error.rls' : 'error.settings_save'), { kind: 'error' }); return; }
          try { await recomputeScores(); showToast(t('settings.french_filter.recomputed'), { kind: 'success' }); }
          catch (err) { reportError(err, { toast: false }); showToast(t('settings.french_filter.recompute_failed'), { kind: 'error' }); }
        },
      });
      return group.root;
    },
  }));
  const delayBox = h('div', {});
  loaders.push(() => renderWithStates(delayBox, {
    ctx, load: loadSettings,
    render: (s) => {
      const days = field({ label: t('settings.contact_delay.label'), type: 'number', inputmode: 'numeric', value: s.contact_follow_up_days ?? '', hint: t('settings.contact_delay.hint') });
      days.input.min = '1'; days.input.max = '120'; days.input.step = '1';
      const submit = button({ label: t('action.save'), variant: 'primary', type: 'submit', extra: { 'data-action': 'save-contact-delay' } });
      const form = h('form', { class: 'form', novalidate: true, 'data-form': 'contact-delay', 'data-nodraft': '' }, days.root, h('div', { class: 'row' }, submit));
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        days.setError(null);
        const v = days.input.value.trim(); const n = Number(v);
        if (v === '' || !Number.isInteger(n) || n < 1 || n > 120) { days.setError(t('settings.contact_delay.error')); days.input.focus(); return; }
        setBusy(submit, true);
        try {
          const r = await setContactFollowUpDefault(n);
          showToast(t('settings.contact_delay.saved', { days: r?.contact_follow_up_days ?? n, count: r?.contacts_using_default ?? 0 }), { kind: 'success' });
        } catch (err) {
          const info = reportError(err, { toast: false });
          if (info.kind !== 'session') { if (String(err?.code) === '22023') days.setError(t('settings.contact_delay.error')); else showToast(t(info.kind === 'rls' ? 'error.rls' : 'error.settings_save'), { kind: 'error' }); }
        }
        setBusy(submit, false);
      });
      return form;
    },
  }));
  return [
    card({ title: t('settings.ui_language'), children: [lang.root] }),
    card({ title: t('settings.french_filter.label'), children: [filterBox] }),
    card({ title: t('settings.contact_delay.title'), children: [delayBox] }),
    verifyPrefCard(),
    card({ title: t('settings.weekly_target'), children: [h('p', { class: 'muted' }, t('goals.settings_hint')), h('a', { class: 'btn btn--secondary', href: '#/goals' }, t('nav.goals'))] }),
  ];
}

// étape 11c : valeur par défaut du filtre « cacher les offres non vérifiées depuis plus de 14 jours » (ui_prefs.verifyHideStale)
function verifyPrefCard() {
  const cb = h('input', { type: 'checkbox', id: 'pref-verify-stale', 'data-pref': 'verify-hide-stale', checked: getPref('verifyHideStale') !== false, 'aria-describedby': 'pref-verify-stale-hint' });
  cb.addEventListener('change', () => { setPref({ verifyHideStale: cb.checked }); saveFilters({ ...loadFilters(), hideStale: cb.checked }); showToast(t('settings.saved'), { kind: 'success' }); });
  return card({ title: t('ui.verify.title'), children: [h('label', { class: 'choice', for: 'pref-verify-stale' }, cb, h('span', {}, t('ui.verify.hide_stale_default'))),
    h('p', { class: 'field__hint', id: 'pref-verify-stale-hint' }, t('ui.verify.hide_stale_hint'))] });
}

// ---------- confidentialité et sécurité ----------
function privacy() {
  const pv = getPref('privacy');
  const blur = h('input', { type: 'checkbox', id: 'pref-blur', 'data-pref': 'blur-on-leave', checked: pv.blurOnLeave });
  blur.addEventListener('change', () => setPref({ privacy: { ...getPref('privacy'), blurOnLeave: blur.checked } }));
  const lock = h('select', { class: 'field__input', id: 'pref-lock', 'data-pref': 'lock-minutes', 'aria-describedby': 'pref-lock-hint' }, LOCK_MINUTES.map((m) => h('option', { value: String(m), selected: pv.lockMinutes === m }, m ? t('ui.privacy.after_minutes', { minutes: m }) : t('ui.privacy.never'))));
  // étape 13b (D71) : déconnexion réelle, option distincte, désactivée par défaut, délai toujours plus long que le masquage
  const signOutSel = h('select', { class: 'field__input', id: 'pref-sign-out', 'data-pref': 'sign-out-minutes', 'aria-describedby': 'pref-sign-out-hint' },
    SIGN_OUT_MINUTES.map((m) => h('option', { value: String(m), selected: pv.signOutMinutes === m }, m ? t('ui.privacy.after_hours', { hours: m / 60 }) : t('ui.privacy.never'))));
  const paintSignOut = () => {
    const p = getPref('privacy');
    [...signOutSel.options].forEach((o) => { const m = Number(o.value); o.disabled = m > 0 && m <= p.lockMinutes; });
    signOutSel.value = String(p.signOutMinutes);
  };
  lock.addEventListener('change', () => { setPref({ privacy: { ...getPref('privacy'), lockMinutes: Number(lock.value) } }); paintSignOut(); });
  signOutSel.addEventListener('change', () => { setPref({ privacy: { ...getPref('privacy'), signOutMinutes: Number(signOutSel.value) } }); paintSignOut(); });
  paintSignOut();
  const drafts = h('input', { type: 'checkbox', id: 'pref-drafts', 'data-pref': 'drafts', checked: getPref('drafts') });
  drafts.addEventListener('change', () => { setPref({ drafts: drafts.checked }); if (!drafts.checked) clearAllDrafts(); });
  const offline = h('input', { type: 'checkbox', id: 'pref-offline', 'data-pref': 'offline', checked: getPref('offline') });
  offline.addEventListener('change', () => { setPref({ offline: offline.checked }); if (!offline.checked) purgeOfflineCopy(); });
  const clearLocal = button({ label: t('ui.privacy.clear_local'), variant: 'secondary', extra: { 'data-action': 'clear-local' }, onClick: () => {
    openModal({ title: t('ui.privacy.clear_local'), body: [h('p', {}, t('ui.privacy.clear_local_text'))], actions: [{ label: t('action.cancel'), variant: 'secondary', onClick: (c) => c() },
      { label: t('ui.privacy.clear_confirm'), variant: 'danger', extra: { 'data-action': 'confirm-clear-local' }, onClick: (c) => { clearAllDrafts(); clearActivity(); purgeOfflineCopy(); c(); showToast(t('ui.privacy.cleared'), { kind: 'info' }); } }] });
  } });
  const out = button({ label: t('auth.sign_out'), variant: 'danger', onClick: () => { clearAllDrafts(); purgeOfflineCopy(); resetHistory(); signOut(); } });
  const everywhere = button({ label: t('ui.privacy.sign_out_everywhere'), variant: 'danger', extra: { 'data-action': 'sign-out-everywhere' }, onClick: () => {
    openModal({ title: t('ui.privacy.sign_out_everywhere'), body: [h('p', {}, t('ui.privacy.sign_out_everywhere_text'))], actions: [{ label: t('action.cancel'), variant: 'secondary', onClick: (c) => c() },
      { label: t('ui.privacy.sign_out_everywhere'), variant: 'danger', extra: { 'data-action': 'confirm-sign-out-everywhere' }, onClick: async (c) => { c(); clearAllDrafts(); purgeOfflineCopy(); resetHistory(); try { await signOutEverywhere(); } catch (err) { reportError(err); } } }] });
  } });
  return [
    card({ title: t('ui.privacy.screen'), children: [
      h('label', { class: 'choice', for: 'pref-blur' }, blur, h('span', {}, t('ui.privacy.blur_on_leave'))),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'pref-lock' }, t('ui.privacy.auto_lock')), lock, h('p', { class: 'field__hint', id: 'pref-lock-hint', 'data-testid': 'lock-honest' }, t('ui.privacy.auto_lock_hint'))),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'pref-sign-out' }, t('ui.privacy.auto_sign_out')), signOutSel, h('p', { class: 'field__hint', id: 'pref-sign-out-hint' }, t('ui.privacy.auto_sign_out_hint'))),
      h('p', { class: 'field__hint' }, t('ui.privacy.keys_hint'))] }),
    card({ title: t('ui.privacy.local_data'), children: [
      h('label', { class: 'choice', for: 'pref-drafts' }, drafts, h('span', {}, t('ui.privacy.drafts'))),
      h('label', { class: 'choice', for: 'pref-offline' }, offline, h('span', {}, t('ui.privacy.offline'))),
      h('p', { class: 'field__hint' }, t('ui.privacy.offline_hint')), h('div', { class: 'row' }, clearLocal)] }),
    card({ title: t('settings.account'), children: [h('p', { class: 'muted' }, t('ui.privacy.sign_out_hint')), h('div', { class: 'row' }, out, everywhere)] }),
  ];
}

// ---------- données : exports, agenda, import, sauvegarde ----------
function data() {
  const fmt = h('select', { class: 'field__input', id: 'export-format', 'data-export-format': '' }, h('option', { value: 'csv' }, t('ui.export.csv')), h('option', { value: 'csv-semicolon' }, t('ui.export.csv_semicolon')), h('option', { value: 'json' }, t('ui.export.json')));
  const exports = Object.keys(DATASETS).map((name) => button({ label: t(DS_KEYS[name]), variant: 'secondary', size: 'sm', iconName: 'download', extra: { 'data-export': name }, onClick: async (e) => {
    const b = e.currentTarget; setBusy(b, true);
    try { const r = await exportDataset(name, fmt.value); showToast(t('ui.export.done', { name: r.name }), { kind: 'info' }); if (r.truncated) showToast(t('ui.export.truncated', { count: r.rows }), { kind: 'info' }); } catch (err) { reportError(err); }
    setBusy(b, false);
  } }));
  const ics = button({ label: t('ui.export.ics'), variant: 'secondary', iconName: 'calendar', extra: { 'data-export': 'ics' }, onClick: async () => {
    try {
      const r = await exportIcs({
        followUp: (a) => t('ui.export.ics_follow_up', { title: a.title, company: a.company ?? '' }),
        interview: (a) => t('ui.export.ics_interview', { title: a.title, company: a.company ?? '' }),
        deadline: (d) => t('ui.export.ics_deadline', { what: [deadlineTitle(d), d.program, d.school].filter(Boolean).join(' · ') }),
      }, t('app.name'));
      showToast(t('ui.export.ics_done', { count: r.count }), { kind: 'info' });
    } catch (err) { reportError(err); }
  } });
  const print = button({ label: t('ui.export.print'), variant: 'secondary', iconName: 'print', onClick: () => window.print() });

  // import CSV d'offres
  const file = h('input', { type: 'file', id: 'import-file', accept: '.csv,text/csv', class: 'field__input', 'data-testid': 'import-file' });
  const preview = h('div', { 'data-testid': 'import-preview' });
  file.addEventListener('change', async () => {
    preview.replaceChildren();
    const f = file.files?.[0]; if (!f) return;
    if (f.size > 1_000_000) { preview.append(h('p', { class: 'field__error' }, t('ui.import.too_big'))); return; }
    const { header, records } = parseCsv(await f.text());
    const missing = 'title company url'.split(' ').filter((c) => !header.includes(c));
    if (missing.length) { preview.append(h('p', { class: 'field__error', 'data-testid': 'import-error' }, t('ui.import.missing_cols', { cols: missing.join(', ') }))); return; }
    const rows = records.map((r) => ({ r, problems: importProblems(r, CONTRACTS) }));
    const ok = rows.filter((x) => !x.problems.length);
    const go = button({ label: t('ui.import.send', { count: ok.length }), variant: 'primary', disabled: !ok.length, extra: { 'data-action': 'confirm-import' }, onClick: async () => {
      setBusy(go, true); let done = 0; let refused = 0; let dup = 0;
      for (const x of ok) {
        // résultat décidé par la base (inséré, doublon fusionné, déjà connu…), comme pour « Ajouter une offre »
        try { const res = await ingestOffer(importPayload(x.r)); if (['inserted', 'inserted_possible_duplicate'].includes(res?.result ?? 'inserted')) done++; else dup++; } catch { refused++; }
      }
      setBusy(go, false); go.disabled = true; file.value = '';
      window.dispatchEvent(new Event('jw:data-changed'));
      preview.replaceChildren(h('p', { role: 'status', 'data-testid': 'import-result' }, t('ui.import.result', { done, refused, dup })));
      if (done) showToast(t('ui.import.result', { done, refused, dup }), { kind: 'success' });
    } });
    preview.append(
      h('p', {}, t('ui.import.summary', { total: rows.length, ok: ok.length, bad: rows.length - ok.length })),
      h('div', { class: 'import-wrap' }, h('table', { class: 'import-preview' }, h('caption', { class: 'sr-only' }, t('ui.import.preview')),
        h('thead', {}, h('tr', {}, IMPORT_COLS.map((c) => h('th', { scope: 'col' }, c)), h('th', { scope: 'col' }, t('ui.import.check')))),
        h('tbody', {}, rows.slice(0, 50).map((x) => h('tr', { 'data-import-ok': String(!x.problems.length) }, IMPORT_COLS.map((c) => h('td', {}, x.r[c] ?? '')),
          h('td', {}, x.problems.length ? t('ui.import.problems', { fields: x.problems.join(', ') }) : t('ui.import.ok'))))))),
      h('p', { class: 'field__hint' }, t('ui.import.hint')), h('div', { class: 'row' }, go));
  });

  // sauvegarde / restauration des préférences
  const backup = button({ label: t('ui.backup.download'), variant: 'secondary', iconName: 'download', extra: { 'data-action': 'download-backup' }, onClick: () => downloadBackup() });
  const restoreFile = h('input', { type: 'file', id: 'restore-file', accept: '.json,application/json', class: 'field__input', 'data-testid': 'restore-file' });
  const restoreMsg = h('p', { role: 'status', 'data-testid': 'restore-status' });
  const undo = button({ label: t('ui.backup.undo_restore'), variant: 'ghost', size: 'sm', disabled: !previousPrefs(), extra: { 'data-action': 'undo-restore' }, onClick: () => { if (undoRestore()) { restoreMsg.textContent = t('ui.backup.undone'); repaintSection('appearance'); } } });
  restoreFile.addEventListener('change', async () => {
    const f = restoreFile.files?.[0]; if (!f) return;
    let obj = null; try { obj = JSON.parse(await f.text()); } catch { obj = null; }
    if (!validateBackup(obj)) { restoreMsg.textContent = t('ui.backup.invalid'); return; }
    openModal({ title: t('ui.backup.restore'), body: [h('p', {}, t('ui.backup.confirm', { date: obj.created_at ? formatDate(new Date(obj.created_at), { dateStyle: 'medium', timeStyle: 'short' }) : '—' }))],
      actions: [{ label: t('action.cancel'), variant: 'secondary', onClick: (c) => { c(); restoreFile.value = ''; } },
        { label: t('ui.backup.restore'), variant: 'primary', extra: { 'data-action': 'confirm-restore' }, onClick: (c) => {
          c(); restoreBackup(obj); restoreFile.value = ''; undo.disabled = false; restoreMsg.textContent = t('ui.backup.restored'); saveTheme(getPref('theme')); repaintSection('appearance'); repaintSection('navigation');
        } }] });
  });

  return [
    card({ title: t('ui.export.title'), children: [h('p', { class: 'muted' }, t('ui.export.help')),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'export-format' }, t('ui.export.format')), fmt),
      h('div', { class: 'row' }, exports), h('div', { class: 'row' }, ics, print)] }),
    card({ title: t('ui.import.title'), children: [h('p', { class: 'muted' }, t('ui.import.help')),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'import-file' }, t('ui.import.file')), file), preview] }),
    card({ title: t('ui.backup.title'), children: [h('p', { class: 'muted' }, t('ui.backup.help')), h('div', { class: 'row' }, backup),
      h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'restore-file' }, t('ui.backup.restore_file')), restoreFile), restoreMsg, h('div', { class: 'row' }, undo)] }),
  ];
}

// ---------- à propos ----------
function about() {
  const sync = h('dd', { 'data-testid': 'sync-status' }, t(`ui.sync.${syncStatus()}`));
  const syncNow = button({ label: t('ui.sync.now'), variant: 'secondary', size: 'sm', extra: { 'data-action': 'sync-now' }, onClick: async () => {
    try { await pushPrefs(); sync.textContent = t('ui.sync.synced'); showToast(t('ui.sync.done'), { kind: 'info' }); } catch { sync.textContent = t('ui.sync.error'); showToast(t('ui.sync.failed'), { kind: 'error' }); }
  } });
  const upd = button({ label: t('ui.update.check'), variant: 'secondary', size: 'sm', onClick: async () => { const ok = await checkForUpdate(); showToast(t(ok ? 'ui.update.checked' : 'ui.update.unavailable'), { kind: 'info' }); } });
  // installation : bouton seulement si le navigateur la propose et si l'appli n'est pas déjà installée ; sinon explication
  const inst = h('dd', { 'data-testid': 'install' });
  const paintInstall = () => inst.replaceChildren(...(isInstalled() ? [t('ui.about.installed')] : canInstall()
    ? [button({ label: t('ui.about.install_button'), variant: 'primary', size: 'sm', extra: { 'data-action': 'install-app' }, onClick: async () => { if (await promptInstall()) showToast(t('ui.about.install_done'), { kind: 'success' }); } })]
    : [t(isIos() ? 'ui.about.install_ios' : 'ui.about.install_hint')]));
  const onInstall = () => { if (inst.isConnected) paintInstall(); else window.removeEventListener('jw:install', onInstall); };
  paintInstall(); window.addEventListener('jw:install', onInstall);
  const errs = recentErrors();
  return [card({ title: t('ui.about.title'), children: [
    h('dl', { class: 'kv' },
      h('dt', {}, t('ui.about.version')), h('dd', { 'data-testid': 'app-version' }, [APP_VERSION, ' (', BUILD_DATE, ')']),
      h('dt', {}, t('ui.about.prefs')), sync,
      h('dt', {}, t('ui.about.install')), inst),
    h('div', { class: 'row' }, syncNow, upd),
    errs.length ? h('details', {}, h('summary', {}, t('ui.about.errors', { count: errs.length })), h('ul', {}, errs.map((e) => h('li', {}, [e.at, ' — ', e.msg])))) : null] })];
}

// ---------- étiquettes (étape 13b, D64) : table tags ; renommer, archiver, restaurer (jamais supprimer) ----------
const TAG_ERRORS = { 22023: 'ui.tags.error_invalid', 23505: 'ui.tags.error_exists', P0002: 'ui.tags.error_missing' };
function tagManager() {
  const list = h('div', { 'data-testid': 'tag-manager', 'aria-live': 'polite' }, h('p', { class: 'muted' }, t('ui.tags.loading')));
  const showArchived = h('input', { type: 'checkbox', id: 'tags-archived', 'data-pref': 'tags-archived' });
  const fail = (err) => { const k = TAG_ERRORS[String(err?.code)]; if (k) showToast(t(k), { kind: 'error' }); else reportError(err); };
  async function paint() {
    let rows;
    try { rows = await listTags(); } catch (err) { list.replaceChildren(h('p', { class: 'muted' }, t('ui.tags.unavailable'))); return; }
    const shown = rows.filter((r) => showArchived.checked || !r.archived);
    if (!shown.length) { list.replaceChildren(h('p', { class: 'muted', 'data-testid': 'tags-empty' }, t('ui.tags.none_yet'))); return; }
    list.replaceChildren(h('ul', { class: 'tagman' }, shown.map((r) => h('li', { class: `tagman__item${r.archived ? ' tagman__item--archived' : ''}`, 'data-tag-row': r.name },
      h('span', { class: 'tag' }, '#', r.name),
      h('span', { class: 'muted' }, t('ui.tags.counts', { offers: r.offers, applications: r.applications, contacts: r.contacts })),
      r.archived ? badge(t('ui.tags.archived'), 'neutral') : null,
      h('span', { class: 'row tagman__actions' },
        r.archived ? null : button({ label: t('ui.tags.rename'), variant: 'secondary', size: 'sm', extra: { 'data-action': 'tag-rename', 'aria-label': t('ui.tags.rename_named', { name: r.name }) }, onClick: () => rename(r) }),
        r.archived
          ? button({ label: t('ui.tags.restore'), variant: 'secondary', size: 'sm', extra: { 'data-action': 'tag-restore', 'aria-label': t('ui.tags.restore_named', { name: r.name }) }, onClick: async () => { try { await restoreTag(r.id); showToast(t('ui.tags.restored', { name: r.name }), { kind: 'success' }); paint(); } catch (err) { fail(err); } } })
          : button({ label: t('ui.tags.archive'), variant: 'secondary', size: 'sm', extra: { 'data-action': 'tag-archive', 'aria-label': t('ui.tags.archive_named', { name: r.name }) }, onClick: async () => {
            try { await archiveTag(r.id); paint(); showToast(t('ui.tags.archived_toast', { name: r.name }), { kind: 'success', timeout: 12000, action: { label: t('action.undo'), onClick: async () => { try { await restoreTag(r.id); paint(); } catch (err) { fail(err); } } } }); } catch (err) { fail(err); }
          } }))))));
  }
  function rename(r) {
    const input = h('input', { class: 'field__input', id: 'tag-rename', maxlength: 24, value: r.name });
    openModal({ title: t('ui.tags.rename_named', { name: r.name }), body: [h('div', { class: 'field' }, h('label', { class: 'field__label', for: 'tag-rename' }, t('ui.tags.new_name')), input, h('p', { class: 'field__hint' }, t('ui.tags.hint')))],
      actions: [{ label: t('action.cancel'), variant: 'secondary', onClick: (c) => c() }, { label: t('action.save'), variant: 'primary', extra: { 'data-action': 'confirm-tag-rename' }, onClick: async (c) => {
        try { const res = await renameTag(r.id, input.value); c(); showToast(t('ui.tags.renamed', { name: res.name }), { kind: 'success' }); paint(); } catch (err) { fail(err); }
      } }] });
  }
  showArchived.addEventListener('change', paint);
  paint();
  return card({ title: t('ui.tags.manage'), children: [h('p', { class: 'field__hint' }, t('ui.tags.manage_hint')), h('label', { class: 'choice', for: 'tags-archived' }, showArchived, h('span', {}, t('ui.tags.show_archived'))), list] });
}

let repaintSection = () => {};

export function renderSettings(body, ctx) {
  const loaders = [];
  const builders = { appearance, navigation, search: () => search(ctx, loaders), privacy, data: () => [...data(), tagManager()], about };
  const holders = {};
  const nav = h('nav', { class: 'settings__nav', 'aria-label': t('ui.settings.sections') }, h('ul', {}, SECTIONS.map(([id, k]) => h('li', {}, (() => {
    const a = h('a', { href: href(`/settings?section=${id}`), 'data-section-link': id }, t(k));
    a.addEventListener('click', (e) => { e.preventDefault(); history.replaceState(null, '', `#/settings?section=${id}`); go(id); });
    return a;
  })()))));
  const sections = h('div', { class: 'settings__sections' }, SECTIONS.map(([id, k]) => { holders[id] = section(id, k, ...builders[id]()); return holders[id]; }));
  repaintSection = (id) => { if (!ctx.isCurrent() || !holders[id] || id === 'search') return; const fresh = section(id, SECTIONS.find((s) => s[0] === id)[1], ...builders[id]()); holders[id].replaceWith(fresh); holders[id] = fresh; };
  function go(id, focus = true) {
    nav.querySelectorAll('a').forEach((a) => a.setAttribute('aria-current', String(a.dataset.sectionLink === id)));
    const el = holders[id]; if (!el) return;
    el.scrollIntoView({ block: 'start' }); if (focus) el.querySelector('h2')?.focus({ preventScroll: true });
  }
  body.append(h('div', { class: 'settings' }, nav, sections));
  const want = currentQuery().get('section');
  if (want && holders[want]) requestAnimationFrame(() => go(want, false));
  void prefs; void getClient;
  return Promise.all(loaders.map((f) => f()));
}
