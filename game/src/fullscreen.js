// Fullscreen helper with standard + webkit prefix fallback.
// Kept DOM-injectable so Node unit tests can verify both branches.

export function isFullscreenActive(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return false;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export function toggleFullscreen(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return false;
  if (isFullscreenActive(doc)) {
    const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
    if (typeof exit !== 'function') return false;
    const result = exit.call(doc);
    if (result && typeof result.catch === 'function') result.catch(() => {});
    return true;
  }
  const root = doc.documentElement;
  const request = root && (root.requestFullscreen || root.webkitRequestFullscreen);
  if (typeof request !== 'function') return false;
  const result = request.call(root);
  if (result && typeof result.catch === 'function') result.catch(() => {});
  return true;
}

export function bindFullscreenSync(doc, onChange) {
  if (!doc || typeof doc.addEventListener !== 'function') return () => {};
  const sync = () => onChange(isFullscreenActive(doc));
  doc.addEventListener('fullscreenchange', sync);
  doc.addEventListener('webkitfullscreenchange', sync);
  sync();
  return () => {
    doc.removeEventListener('fullscreenchange', sync);
    doc.removeEventListener('webkitfullscreenchange', sync);
  };
}
