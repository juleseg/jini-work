/* Script classique (non module), chargé dans <head> : applique le thème, l'apparence (accent, densité, taille du texte,
   animations, menu replié) et la langue avant le premier affichage pour éviter un flash. */
(function () {
  var d = document.documentElement;
  try {
    var theme = localStorage.getItem('jw.theme');
    var dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    d.dataset.theme = dark ? 'dark' : 'light';
    var ui = JSON.parse(localStorage.getItem('jw.ui') || 'null');
    var p = ui && ui.prefs;
    if (p) {
      if (/^(navy|teal|plum|forest|graphite|rust)$/.test(p.accent)) d.dataset.accent = p.accent;
      if (/^(comfortable|compact|very_compact)$/.test(p.density)) d.dataset.density = p.density;
      if ([100, 112, 125, 137, 150].indexOf(Number(p.textScale)) >= 0) { d.style.setProperty('--text-scale', String(p.textScale / 100)); if (p.textScale >= 125) d.dataset.text = 'large'; }
      if (p.motion === 'reduce') d.dataset.motion = 'reduce';
      if (p.sidebar === 'collapsed') d.dataset.sidebar = 'collapsed';
    }
    var lang = localStorage.getItem('jw.lang');
    if (lang === 'fr' || lang === 'en') d.lang = lang;
  } catch (e) {
    d.dataset.theme = 'light';
  }
})();
