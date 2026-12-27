import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';
const npmCmd = isWin ? 'npm.cmd' : 'npm';

// Ensure @samrajya/shared dist is built so `npm install && npm run dev` works on a fresh clone
console.log('\x1b[33mBuilding @samrajya/shared...\x1b[0m');
const buildShared = spawnSync(npmCmd, ['--workspace=@samrajya/shared', 'run', 'build'], {
  cwd: rootDir,
  stdio: 'inherit',
  shell: isWin,
});
if (buildShared.status !== 0) {
  process.exit(buildShared.status ?? 1);
}

const children = [];

function startProcess(name, args, colorCode) {
  const child = spawn(npmCmd, args, {
    cwd: rootDir,
    stdio: ['inherit', 'pipe', 'pipe'],
    env: { ...process.env, FORCE_COLOR: '1' },
    shell: isWin,
  });

  const prefix = `\x1b[${colorCode}m[${name}]\x1b[0m `;
  const pipeLines = (stream, target) => {
    let buf = '';
    stream.on('data', (chunk) => {
      buf += chunk.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? '';
      for (const line of lines) {
        target.write(prefix + line + '\n');
      }
    });
    stream.on('end', () => {
      if (buf.length > 0) target.write(prefix + buf + '\n');
    });
  };

  pipeLines(child.stdout, process.stdout);
  pipeLines(child.stderr, process.stderr);

  child.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`${prefix}exited with code ${code}`);
    }
  });

  children.push(child);
  return child;
}

console.log('\x1b[33mStarting Samrajya: Empires of Medieval India (dev mode)...\x1b[0m');
startProcess('server', ['--workspace=@samrajya/server', 'run', 'dev'], '36');
startProcess('client', ['--workspace=@samrajya/client', 'run', 'dev'], '35');

function shutdown() {
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGINT');
    }
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
