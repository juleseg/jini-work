// Exportations, import CSV, sauvegarde et restauration (étape 13).
// Les exports recopient les lignes des vues de la base telles quelles (aucun recalcul). L'import d'offres passe par la
// même fonction de la base que « Ajouter une offre » (ingest_offer) ; la restauration ne touche que les préférences
// d'interface et garde l'ancienne version pour pouvoir revenir en arrière : rien n'est jamais supprimé.
import { getClient } from '../supabase.js';
import { prefs, replaceAll } from './store.js';
import { activity } from './history.js';
import { APP_VERSION } from '../version.js';
import { tagMap } from '../tags/api.js';

const stamp = () => new Date().toISOString().slice(0, 10);
const must = ({ data, error }) => { if (error) throw error; return data ?? []; };

/** Déclenche le téléchargement d'un fichier produit dans le navigateur. */
export function download(name, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.rel = 'noopener';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return { name, size: blob.size };
}

// CSV : séparateur virgule, UTF-8 avec BOM (Excel), guillemets doublés, protection contre l'injection de formules.
const cell = (v, sep) => {
  if (v == null) return '';
  if (typeof v === 'number') return String(v); // un nombre (même négatif) n'est jamais une formule
  let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return s.includes(sep) || /["\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function toCsv(rows, cols, sep = ',') {
  const keys = cols ?? [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return `\uFEFF${[keys.join(sep), ...rows.map((r) => keys.map((k) => cell(r[k], sep)).join(sep))].join('\r\n')}\r\n`;
}
export const downloadCsv = (base, rows, cols, sep = ',') => download(`jini-work-${base}-${stamp()}.csv`, toCsv(rows, cols, sep), 'text/csv;charset=utf-8');
export const downloadJson = (base, data) => download(`jini-work-${base}-${stamp()}.json`, JSON.stringify(data, null, 2), 'application/json');

/** Jeux de données exportables : lecture seule, colonnes choisies (jamais d'adresse e-mail ni de téléphone en CSV). */
export const DATASETS = {
  // étape 13b : colonne « tags » lue dans la table des étiquettes (v_tag_links), noms séparés par « | »
  offers: { table: 'offers', cols: 'id,title,company,city,location_zone,contract_type,work_mode,score,grade,lang_risk,triage,deadline_at,first_seen_at,url', tagKind: 'offer' },
  applications: { table: 'v_pipeline', cols: 'id,title,company,status,channel,applied_at,next_follow_up_at,follow_up_count,next_interview_at,pipeline_column', tagKind: 'application' },
  contacts: { table: 'v_contacts', cols: 'id,full_name,company,role_title,contact_type,preferred_language,next_follow_up_at,archived_at', tagKind: 'contact' },
  programs: { table: 'v_master_programs', cols: 'id,school,program,status,degree_level,city,application_open,application_close,alternance_available,archived_at' },
  deadlines: { table: 'v_deadlines', cols: 'kind,school,program,detail,label,due_on' },
  stats_weekly: { table: 'v_stats_weekly', cols: '*' },
  stats_breakdown: { table: 'v_stats_breakdown', cols: '*' },
  tags: { table: 'v_tags', cols: 'id,name,archived,archived_at,offers,applications,contacts,total' },
  stats_tags: { table: 'v_stats_tags', cols: 'name,offers,contacts,tracked,applied,eligible,responses,interviews,enough,response_rate_pct,interview_rate_pct' },
};
const PAGE = 1000; export const MAX_ROWS = 20000;
export async function fetchDataset(name) {
  const d = DATASETS[name]; const c = await getClient();
  // par pages de 1 000 (plafond habituel de l'API), 20 000 lignes au plus
  const rows = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const part = must(await c.from(d.table).select(d.cols).range(from, from + PAGE - 1));
    rows.push(...part);
    if (part.length < PAGE) break;
  }
  if (d.cols === '*') return rows;
  const keep = d.cols.split(','); // jamais plus que les colonnes prévues (pas d'e-mail ni de téléphone)
  const tags = d.tagKind ? await tagMap(d.tagKind) : null;
  return rows.map((r) => ({ ...Object.fromEntries(keep.map((k) => [k, r[k] ?? null])), ...(tags ? { tags: (tags.get(r.id) ?? []).join(' | ') } : {}) }));
}
export async function exportDataset(name, format) {
  const rows = await fetchDataset(name);
  const r = format === 'json' ? downloadJson(name, rows) : downloadCsv(name, rows, undefined, format === 'csv-semicolon' ? ';' : ',');
  return { ...r, rows: rows.length, truncated: rows.length >= MAX_ROWS };
}

// Agenda .ics : relances et entretiens des candidatures, échéances du master et du test (dates calculées par la base).
const icsEsc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsDate = (d) => String(d).slice(0, 10).replace(/-/g, '');
const icsStamp = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
// Repli des lignes à 75 octets (RFC 5545), sans couper un caractère UTF-8 en deux.
const enc = new TextEncoder();
function fold(line) {
  const out = []; let cur = ''; let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += n;
  }
  out.push(cur);
  return out.map((s, i) => (i ? ` ${s}` : s)).join('\r\n');
}
export function toIcs(events, calName) {
  const now = icsStamp(new Date());
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Jini Work//Job search//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${icsEsc(calName)}`];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}@jini-work`, `DTSTAMP:${now}`);
    if (e.allDay) { const d = icsDate(e.at); const n = new Date(`${String(e.at).slice(0, 10)}T12:00:00Z`); n.setUTCDate(n.getUTCDate() + 1); lines.push(`DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${icsDate(n.toISOString())}`); }
    else { const s = new Date(e.at); lines.push(`DTSTART:${icsStamp(s)}`, `DTEND:${icsStamp(new Date(s.getTime() + 3600_000))}`); }
    lines.push(`SUMMARY:${icsEsc(e.title)}`);
    if (e.url) lines.push(`URL:${e.url}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
/** Construit les évènements depuis les vues ; `labels` fournit les intitulés traduits. */
export async function calendarEvents(labels) {
  const c = await getClient();
  const [apps, dl] = await Promise.all([
    c.from('v_pipeline').select('id,title,company,next_follow_up_at,next_interview_at,is_closed').then(must, () => []),
    c.from('v_deadlines').select('kind,ref_id,school,program,detail,label,due_on').then(must, () => []),
  ]);
  const base = location.href.split('#')[0];
  const ev = [];
  for (const a of apps) {
    if (a.is_closed) continue;
    if (a.next_follow_up_at) ev.push({ uid: `fu-${a.id}`, allDay: true, at: a.next_follow_up_at, title: labels.followUp(a), url: `${base}#/applications/detail?id=${a.id}` });
    if (a.next_interview_at) ev.push({ uid: `iv-${a.id}`, allDay: false, at: a.next_interview_at, title: labels.interview(a), url: `${base}#/applications/detail?id=${a.id}` });
  }
  dl.forEach((d, i) => ev.push({ uid: `dl-${d.kind}-${d.ref_id ?? i}`, allDay: true, at: d.due_on, title: labels.deadline(d) }));
  return ev.filter((e) => e.at).sort((x, y) => String(x.at).localeCompare(String(y.at)));
}
export async function exportIcs(labels, calName) {
  const ev = await calendarEvents(labels);
  return { ...download(`jini-work-agenda-${stamp()}.ics`, toIcs(ev, calName), 'text/calendar;charset=utf-8'), count: ev.length };
}

// Import CSV : lecture tolérante (virgule ou point-virgule, guillemets), aperçu avant envoi, une offre à la fois.
export function parseCsv(text) {
  const src = text.replace(/^\uFEFF/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = []; let cur = ''; let q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === '"') { if (src[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  const clean = rows.filter((r) => r.some((x) => x.trim() !== ''));
  if (!clean.length) return { header: [], records: [] };
  const header = clean[0].map((h) => h.trim().toLowerCase());
  return { header, records: clean.slice(1, 501).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()]))) };
}
/** Colonnes reconnues pour une offre : celles du formulaire « Ajouter une offre » (les autres sont ignorées).
 *  Titre, entreprise et lien https sont obligatoires ; la base applique ensuite score, doublons et exclusions. */
export const IMPORT_COLS = 'title company url city contract_type'.split(' ');
export function importProblems(rec, contracts) {
  const p = [];
  if (!rec.title) p.push('title');
  if (!rec.company) p.push('company');
  if (!/^https:\/\/\S+$/i.test(rec.url || '')) p.push('url');
  if (rec.contract_type && !contracts.includes(rec.contract_type)) p.push('contract_type');
  return p;
}
export function importPayload(rec) {
  const p = { url: rec.url, title: rec.title.slice(0, 300), company: rec.company.slice(0, 200), source_kind: 'other', contract_type: rec.contract_type || 'unknown' };
  if (rec.city) p.city = rec.city.slice(0, 120);
  return p;
}

// Sauvegarde / restauration des préférences (+ journal en lecture seule). Restaurer garde la version remplacée.
const BACKUP_KEY = 'jw.ui.before-restore';
export function backupObject() {
  return { kind: 'jini-work-backup', version: 1, app_version: APP_VERSION, created_at: new Date().toISOString(), ui_prefs: prefs(), activity: activity() };
}
export const downloadBackup = () => downloadJson('backup', backupObject());
export function validateBackup(obj) {
  if (!obj || obj.kind !== 'jini-work-backup' || typeof obj.ui_prefs !== 'object' || Array.isArray(obj.ui_prefs)) return false;
  return true;
}
export function restoreBackup(obj) {
  try { localStorage.setItem(BACKUP_KEY, JSON.stringify({ at: Date.now(), prefs: prefs() })); } catch { /* ignoré */ }
  replaceAll(obj.ui_prefs);
}
export function previousPrefs() { try { return JSON.parse(localStorage.getItem(BACKUP_KEY) || 'null'); } catch { return null; } }
export function undoRestore() { const p = previousPrefs(); if (p?.prefs) { replaceAll(p.prefs); return true; } return false; }
