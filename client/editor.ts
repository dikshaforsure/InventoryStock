import { useEffect, useRef, useState } from 'react';
import { deviceName } from './workspace';

// One editor at a time (owner decision, December 6, 2026), hosted server only. The first tab to open a screen
// edits it; every other tab or device that opens the same screen of the same account is view-only, follows the
// editor's synced work, and can take ownership. The hold is renewed every 5 seconds while the tab is open (about once a minute when the browser throttles a hidden tab) and
// lapses on the server after 2 minutes without renewal. Offline, or where the server has no /api/editor, the tab
// edits as before, so offline work is never blocked.
export type EditorMode = 'checking' | 'editor' | 'viewer';
const tab = crypto.randomUUID();

// `reclaim` (December 6, 2026, fourth decision): true while this tab holds work edited offline that has not reached the
// server yet. Reconnected, such a tab takes the screen back instead of becoming view-only, so its offline edits sync
// and the other device follows them (a hold lapses while a device is offline, so another one may have taken it).
export function useEditor(key: string | undefined, reclaim?: () => boolean) {
  const [mode, setMode] = useState<EditorMode>(key ? 'checking' : 'editor');
  const [holder, setHolder] = useState('');
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const ask = useRef<(take: boolean) => Promise<void>>(async () => undefined);
  const reclaimRef = useRef(reclaim);
  reclaimRef.current = reclaim;

  useEffect(() => {
    if (!key) { setMode('editor'); return; }
    let live = true;
    ask.current = async (take: boolean) => {
      if (!navigator.onLine) { if (live && modeRef.current === 'checking') setMode('editor'); return; }
      try {
        const response = await fetch('/api/editor', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key, holder: tab, device: deviceName(), take: take || Boolean(reclaimRef.current?.()) }) });
        if (!live) return;
        if (!response.ok) { if (modeRef.current === 'checking') setMode('editor'); return; }
        const answer: { mode: 'editor' | 'viewer'; device: string } = await response.json();
        if (!live) return;
        setHolder(answer.device);
        setMode(answer.mode);
      } catch {
        if (live && modeRef.current === 'checking') setMode('editor');
      }
    };
    void ask.current(false);
    const renew = () => { if (document.visibilityState === 'visible' || modeRef.current === 'editor') void ask.current(false); };
    const timer = window.setInterval(renew, 5000);
    const wake = () => { if (document.visibilityState === 'visible') void ask.current(false); };
    document.addEventListener('visibilitychange', wake);
    addEventListener('online', wake);
    addEventListener('focus', wake);
    // Leaving the page frees the screen at once for the next tab or device.
    const release = () => {
      if (modeRef.current !== 'editor') return;
      void fetch('/api/editor?key=' + encodeURIComponent(key) + '&holder=' + tab, { method: 'DELETE', keepalive: true }).catch(() => undefined);
    };
    addEventListener('pagehide', release);
    return () => {
      live = false; release(); clearInterval(timer);
      document.removeEventListener('visibilitychange', wake);
      removeEventListener('online', wake); removeEventListener('focus', wake); removeEventListener('pagehide', release);
      setMode('checking');
    };
  }, [key]);

  return { mode, holder, readOnly: mode === 'viewer', take: () => ask.current(true) };
}

export const viewOnlyText = (holder: string) =>
  `View only: you are editing this ${!holder ? 'in another tab or on another device' : holder === deviceName() ? 'in another tab on this device'
    : 'on ' + holder}. It updates here as you work there. ` +
  'To edit here instead, take ownership; the other one then becomes view only.';
