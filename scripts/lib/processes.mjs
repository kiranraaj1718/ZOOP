import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

async function powershell(script) {
  const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    windowsHide: true,
  });
  const text = stdout.trim();
  return text ? [JSON.parse(text)].flat() : [];
}

/**
 * Looks up processes by ID. The creation time matters: Windows reuses process IDs, so an ID alone
 * does not prove that a process is still the one this project started.
 */
export async function describeProcesses(pids) {
  const ids = pids.filter(Number.isInteger);
  if (ids.length === 0) return new Map();
  const filter = ids.map((id) => `ProcessId=${id}`).join(' OR ');
  const rows = await powershell(
    `Get-CimInstance Win32_Process -Filter '${filter}' | ForEach-Object { [pscustomobject]@{ pid = [int]$_.ProcessId; name = $_.Name; created = $_.CreationDate.ToUniversalTime().ToString('o') } } | ConvertTo-Json -Compress`,
  );
  return new Map(rows.map((row) => [row.pid, row]));
}

/** Finds which program is listening on each port. */
export async function findListeners(ports) {
  const list = ports.map(Number).join(',');
  const rows = await powershell(
    `Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in ${list} } | ForEach-Object { [pscustomobject]@{ port = [int]$_.LocalPort; address = $_.LocalAddress; pid = [int]$_.OwningProcess; name = (Get-Process -Id $_.OwningProcess -ErrorAction SilentlyContinue).ProcessName } } | ConvertTo-Json -Compress`,
  );
  return new Map(rows.map((row) => [row.port, row]));
}

/** Stops a process and the processes it started. */
export async function killTree(pid) {
  await execFileAsync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }).catch(() => {});
}
