import { spawn } from 'node:child_process';

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const backendHealthUrl = process.env.BACKEND_HEALTH_URL || 'http://127.0.0.1:5000/api/health';

const children = [];
let shuttingDown = false;

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGINT');
    }
  }
  setTimeout(() => process.exit(exitCode), 500);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

async function waitForBackendReady(timeoutMs = 30000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (shuttingDown) return false;
    try {
      const res = await fetch(backendHealthUrl);
      if (res.ok) return true;
    } catch {
      // Backend still booting; retry briefly
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return false;
}

console.log('[YSLOLX] Starting backend on http://127.0.0.1:5000 ...');
const backendProc = spawn(npmCmd, ['--prefix', 'backend', 'run', 'dev'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});
children.push(backendProc);

backendProc.on('exit', (code) => {
  if (!shuttingDown) {
    console.error(`[YSLOLX] Backend exited unexpectedly (code ${code ?? 'unknown'}).`);
    shutdown(typeof code === 'number' ? code : 1);
  }
});

const ready = await waitForBackendReady();
if (!ready && !shuttingDown) {
  console.warn('[YSLOLX] Backend health check timed out; starting frontend anyway.');
} else if (ready) {
  console.log('[YSLOLX] Backend is healthy! Starting Vite frontend on http://localhost:5173 ...');
}

if (!shuttingDown) {
  const frontendProc = spawn(npmCmd, ['--prefix', 'frontend', 'run', 'dev'], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  children.push(frontendProc);

  frontendProc.on('exit', (code) => {
    if (!shuttingDown) {
      shutdown(typeof code === 'number' ? code : 0);
    }
  });
}
