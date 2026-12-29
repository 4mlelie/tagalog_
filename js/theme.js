// Läuft vor dem ersten Bild, damit nichts aufblitzt.
(() => {
  const mq = matchMedia('(prefers-color-scheme: dark)');
  window.applyTheme = (t) => {
    if (t) localStorage.setItem('theme', t);
    const want = localStorage.getItem('theme') || 'auto';
    const dark = want === 'dark' || (want === 'auto' && mq.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', dark ? '#10201f' : '#f3f6f3');
  };
  mq.addEventListener('change', () => window.applyTheme());
  window.applyTheme();
})();
