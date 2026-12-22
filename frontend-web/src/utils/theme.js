// Apply one theme consistently across the whole document.
export function applyTheme(theme = 'light') {
  const resolved = theme === 'system'
    ? (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
    : theme;
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.classList.toggle('dark', resolved === 'dark');
  root.style.colorScheme = resolved;
  try { localStorage.setItem('safespend_theme', theme); } catch {}
}

export function readCachedTheme() {
  try { return localStorage.getItem('safespend_theme') || 'light'; } catch { return 'light'; }
}
