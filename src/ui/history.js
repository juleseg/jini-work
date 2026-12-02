// Annuler / rétablir et journal d'activité (étape 13).
// Chaque action réussie qui affiche une notification est notée dans le journal ; celles qui proposent « Annuler »
// entrent dans la pile d'annulation (Ctrl/Cmd+Z), même après la disparition de la notification.
// « Rétablir » (Ctrl/Cmd+Maj+Z) n'existe que pour les actions qui fournissent leur fonction d'origine (`redo`) :
// rejouer une action quelconque à l'aveugle pourrait contourner une règle de la base (D65).
// Rien n'est calculé ici : l'annulation appelle les mêmes fonctions de la base que le bouton « Annuler ».
const KEY = 'jw.activity';
const MAX = 200;
const UNDO_TTL = 10 * 60 * 1000; // au-delà, l'annulation reste possible depuis l'écran concerné, pas au clavier

const undoStack = [];
const redoStack = [];
const listeners = new Set();
let log = null;

function readLog() {
  if (log) return log;
  try { log = JSON.parse(localStorage.getItem(KEY) || '[]'); if (!Array.isArray(log)) log = []; } catch { log = []; }
  return log;
}
function writeLog() { try { localStorage.setItem(KEY, JSON.stringify(log.slice(0, MAX))); } catch { /* ignoré */ } }
const notify = () => listeners.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });

export function onHistoryChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export const activity = () => readLog().slice();
export function clearActivity() { log = []; writeLog(); notify(); }
/** Déconnexion : journal et piles d'annulation vidés (rien ne doit survivre à la session). */
export function resetHistory() { undoStack.length = 0; redoStack.length = 0; clearActivity(); }
export const canUndo = () => undoStack.some((e) => Date.now() - e.at < UNDO_TTL && !e.used);
export const canRedo = () => redoStack.length > 0;

function addLog(kind, message) {
  readLog().unshift({ at: new Date().toISOString(), kind, message: String(message).slice(0, 200), route: location.hash.split('?')[0] || '#/' });
  if (log.length > MAX) log.length = MAX;
  writeLog();
}

/** Appelé par showToast. `action` : { label, onClick, undo?: true, redo?: async () => undoFn|undefined } */
export function record({ message, kind, action, el }) {
  if (kind !== 'success') return;
  addLog('done', message);
  if (action?.undo) {
    undoStack.push({ at: Date.now(), message, run: action.onClick, redo: action.redo, el, used: false });
    if (undoStack.length > 30) undoStack.shift();
    redoStack.length = 0;
  }
  notify();
}
/** Marque l'entrée comme utilisée quand l'annulation est faite depuis la notification elle-même. */
export function markUsed(run) { const e = undoStack.find((x) => x.run === run); if (e) { e.used = true; pushRedo(e); notify(); } }
function pushRedo(e) { if (e.redo) redoStack.push(e); }

export async function undoLast() {
  for (let i = undoStack.length - 1; i >= 0; i--) {
    const e = undoStack[i];
    if (e.used || Date.now() - e.at >= UNDO_TTL) continue;
    e.used = true; e.el?.remove();
    try { await e.run(); } catch (err) { e.used = false; throw err; } // l'entrée reste disponible si la base refuse
    undoStack.splice(undoStack.indexOf(e), 1);
    addLog('undone', e.message);
    pushRedo(e); notify();
    return true;
  }
  return false;
}

export async function redoLast() {
  const e = redoStack.pop();
  if (!e) return false;
  let nextUndo;
  try { nextUndo = await e.redo(); } catch (err) { redoStack.push(e); throw err; }
  addLog('redone', e.message);
  if (typeof nextUndo === 'function') undoStack.push({ at: Date.now(), message: e.message, run: nextUndo, redo: e.redo, used: false });
  notify();
  return true;
}
