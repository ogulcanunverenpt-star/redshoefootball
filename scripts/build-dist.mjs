// Builds the whole web app into dist/:
//   dist/            <- public/ (HTML pages, shared JS, root GLB assets)
//   dist/game/       <- redshoeson Vite build (served at /game/)
// The Express server serves dist/, so one folder is all that is deployed.
import { cpSync, rmSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const client = path.join(root, 'redshoeson');

rmSync(dist, { recursive: true, force: true });
cpSync(path.join(root, 'public'), dist, { recursive: true });
// Browser bundle for the encrypted lobby chat (installed as a root dependency).
cpSync(path.join(root, 'node_modules', 'crypto-js', 'crypto-js.js'), path.join(dist, 'js', 'crypto-js.js'));

if (!existsSync(path.join(client, 'node_modules'))) {
  execSync('npm install', { cwd: client, stdio: 'inherit', shell: true });
}
execSync('npm run build', { cwd: client, stdio: 'inherit', shell: true });

console.log(`Build complete: ${dist}`);
