import { useEffect, useState } from 'react';

/**
 * The simple interface: the screens most people need (generate, the document
 * library, review and approval, settings), with the rest of the platform one
 * click away. Nothing is removed: every page and its data stay reachable by
 * link and by search, and "Show all sections" brings them back to the menu.
 * Remembered per browser; storage can be blocked, so it defaults to simple.
 */
const KEY = 'autgrc.fullInterface';
const EVENT = 'autgrc-interface-mode';

function read() {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function useSimpleMode() {
  const [full, setFull] = useState(read);
  useEffect(() => {
    const sync = () => setFull(read());
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener('storage', sync); };
  }, []);
  const setMode = (nextFull) => {
    try { localStorage.setItem(KEY, nextFull ? '1' : '0'); } catch { /* not remembered */ }
    setFull(nextFull);
    window.dispatchEvent(new Event(EVENT));
  };
  return { simple: !full, setFull: setMode };
}
