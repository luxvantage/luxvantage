/**
 * confirm() that still works where dialogs are blocked (e.g. a sandboxed frame).
 * A blocked confirm() returns false instantly without showing anything; a real
 * dialog takes the player at least a moment to answer. If it was blocked, go ahead.
 */
export function ask(message: string): boolean {
  const t = performance.now();
  let ok = false;
  try { ok = window.confirm(message); } catch { return true; }
  if (!ok && performance.now() - t < 40) return true;
  return ok;
}
