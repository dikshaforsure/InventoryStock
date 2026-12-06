// Production pilot: is this page served by the hosted server? The hosted server marks every response with the
// spectov-hosted cookie; the device remembers it, so the answer holds offline too. The H-phase test server never
// sets it, so its accepted behaviour is unchanged. One definition for every module (it used to be set only once
// the count editor had opened, which left the Coordinator's and Reviewer's browsers in H-phase mode).
const key = 'spectov-hosted';
// Hosted: a page without a session goes to the welcome page (the first page before sign-in), but only while
// online, and at most once in 10 seconds, so an offline lock or a quick bounce never loops.
export function toWelcome(): boolean {
  if (!hostedDevice() || !navigator.onLine) return false;
  try {
    const last = Number(sessionStorage.getItem('spectov-welcome-at') ?? 0);
    if (Date.now() - last < 10000) return false;
    sessionStorage.setItem('spectov-welcome-at', String(Date.now()));
  } catch { /* storage unavailable */ }
  location.replace('/welcome');
  return true;
}

export function hostedDevice(): boolean {
  try {
    if (localStorage.getItem(key) === '1') return true;
    if (typeof document !== 'undefined' && /(?:^|;\s*)spectov-hosted=1(?:;|$)/.test(document.cookie)) {
      localStorage.setItem(key, '1');
      return true;
    }
  } catch { /* storage unavailable */ }
  return false;
}
