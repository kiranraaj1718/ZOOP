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

/**
 * What Windows recorded between two moments about the end of the session: shutdown or sign-out started
 * (1074), sleep (42), wake (107), an unexpected shutdown (6008). Read only; nothing is changed. Used to explain
 * services that stopped without "npm stop" (F-46: on 25 Dec 2026 a power off from the Start menu ended them all).
 */
export async function powerEvents(from, to = new Date()) {
  const script = [
    `$from = [datetime]::Parse('${from.toISOString()}').ToLocalTime(); $to = [datetime]::Parse('${to.toISOString()}').ToLocalTime();`,
    "Get-WinEvent -FilterHashtable @{ LogName = 'System'; Id = 1074, 42, 107, 6008; StartTime = $from; EndTime = $to } -ErrorAction SilentlyContinue",
    "| Sort-Object TimeCreated | Select-Object -First 20 | ForEach-Object { [pscustomobject]@{ at = $_.TimeCreated.ToUniversalTime().ToString('o'); id = $_.Id; text = (($_.Message -split [char]10)[0]).Trim() } } | ConvertTo-Json -Compress",
  ].join(' ');
  return powershell(script).catch(() => []);
}
