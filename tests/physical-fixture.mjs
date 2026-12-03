import { execFile, execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { promisify } from 'node:util';

const origin = 'http://127.0.0.1:4173';
const profile = resolve('.local', 'h2d-physical-edge');
const cookie = 'spectov_h2d_physical';
const recoveryCookie = 'spectov_physical_recovery';
const targetTimeout = 30_000;

function run(command, args) {
  return execFileSync(command, args, { encoding: 'utf8', windowsHide: true }).trim();
}

export function physicalTarget() {
  if (process.platform !== 'win32') throw new Error('Physical qualification requires Windows');
  if (run('git', ['status', '--porcelain'])) throw new Error('Physical qualification requires a clean candidate');
  const revision = run('git', ['rev-parse', 'HEAD']);
  const hardware = JSON.parse(run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `
    $ErrorActionPreference = 'Stop'
    $system = Get-CimInstance Win32_ComputerSystem
    $os = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion'
    $edge = Get-Item (Join-Path \${env:ProgramFiles(x86)} 'Microsoft\\Edge\\Application\\msedge.exe')
    $power = Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Power\\User\\PowerSchemes'
    Add-Type -AssemblyName System.Windows.Forms
    [ordered]@{
      powerSource = [System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus.ToString()
      overlay = "$($power.ActiveOverlayAcPowerScheme)|$($power.ActiveOverlayDcPowerScheme)"
      machine = (Get-CimInstance Win32_ComputerSystemProduct).UUID
      model = $system.Model
      bios = (Get-CimInstance Win32_BIOS).SMBIOSBIOSVersion
      windows = "$($os.EditionID) $($os.CurrentBuild).$($os.UBR)"
      edge = $edge.VersionInfo.ProductVersion
      executable = $edge.FullName
    } | ConvertTo-Json -Compress
  `]));
  if (Object.values(hardware).some(value => !value) || !/^\d+(\.\d+){3}$/.test(hardware.edge))
    throw new Error('Incomplete physical inventory');
  const power = ['/a', '/qh'].map(flag => run('powercfg.exe', [flag]));
  const digest = createHash('sha256').update(JSON.stringify({ revision, profile, origin, hardware, power })).digest('hex');
  return { digest, revision, profile, edge: hardware.edge, executable: hardware.executable };
}

export function physicalAuthority(token, edge, matchesTarget, authenticatedAt, cookieName = cookie) {
  return request => {
    const versions = request.get('sec-ch-ua-full-version-list') || '';
    if (Date.now() >= authenticatedAt + 86400000 || request.get('host') !== '127.0.0.1:4173' ||
        !versions.split(',').some(part => part.trim() === `"Microsoft Edge";v="${edge}"`) ||
        !(request.get('cookie') || '').split(';').some(part => part.trim() === `${cookieName}=${token}`)) return null;
    try {
      if (matchesTarget()) return { tenantId: 'north', userId: 'counter', authenticatedAt };
    } catch { /* Unavailable inventory locks the fixture. */ }
    return null;
  };
}

export function physicalRecovery(checkRecoveryCredential) {
  let recoveryKey;
  let recoveryItem;
  return {
    async beginRecovery(request, item) {
      if (recoveryKey || !checkRecoveryCredential(request)) {
        console.error(JSON.stringify({ fixture: 'recovery-exchange',
          reason: recoveryKey ? 'already-exchanged' : 'recovery-credential' }));
        return null;
      }
      recoveryKey = randomUUID();
      recoveryItem = item;
      return recoveryKey;
    },
    reauthenticate(request) {
      if (!recoveryKey || request.get('x-spectov-recovery-key') !== recoveryKey) return null;
      const principal = checkRecoveryCredential(request);
      return principal ? { ...principal, recoveryItem } : null;
    },
  };
}

export async function enrollPhysical(target, approvedDigest) {
  if (target.digest !== approvedDigest) throw new Error('Qualified target fingerprint mismatch');
  const token = randomUUID();
  const recoveryToken = randomUUID();
  const issued = Date.now();
  // Loaded only for enrollment, so the per-request target check stays a light child process.
  const { chromium } = await import('@playwright/test');
  const context = await chromium.launchPersistentContext(profile, { executablePath: target.executable, headless: false });
  try {
    const credential = { domain: '127.0.0.1', path: '/api', httpOnly: true,
      sameSite: 'Strict', expires: Math.floor(issued / 1000) + 86400 };
    await context.addCookies([
      { ...credential, name: cookie, value: token },
      { ...credential, name: recoveryCookie, value: recoveryToken },
    ]);
  } finally {
    await context.close();
  }
  const matchesTarget = () => physicalTarget().digest === approvedDigest;
  const checkEnrollment = physicalAuthority(token, target.edge, matchesTarget, issued);
  const checkEnrollmentCookie = physicalAuthority(token, target.edge, () => true, issued);
  const checkRecoveryCredential = physicalAuthority(recoveryToken, target.edge, () => true, issued, recoveryCookie);
  return {
    ...physicalRecovery(checkRecoveryCredential),
    authenticate(request) {
      if ((request.originalUrl === '/api/recovery-exchange' && request.method === 'POST') ||
          (request.originalUrl === '/api/item' && request.method === 'GET' && !request.get('x-spectov-recovery-key'))) {
        return checkEnrollmentCookie(request);
      }
      return checkEnrollment(request);
    },
    async verifyTarget(request) {
      // The full inventory is recomputed for every protected request and must equal the approved
      // digest exactly. The limit only bounds a slow inventory (cold PowerShell and CIM queries).
      const started = Date.now();
      const refuse = (reason, details = {}) => {
        console.error(JSON.stringify({ fixture: 'verify-target', reason, path: request.originalUrl,
          elapsedMs: Date.now() - started, ...details }));
        return false;
      };
      let digest;
      try {
        const { stdout } = await promisify(execFile)(process.execPath,
          ['--input-type=module', '-e', "import { physicalTarget } from './tests/physical-fixture.mjs'; console.log(physicalTarget().digest);"],
          { encoding: 'utf8', timeout: targetTimeout, windowsHide: true });
        digest = stdout.trim();
      } catch (error) {
        return refuse(error?.killed ? 'inventory-timeout' : 'inventory-failed', { message: String(error?.message ?? error).slice(0, 200) });
      }
      if (digest !== approvedDigest) return refuse('fingerprint-mismatch', { digest });
      if (!checkEnrollmentCookie(request)) return refuse('enrollment-credential');
      return true;
    },
  };
}
