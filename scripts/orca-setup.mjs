// Setup de workspace para Orca: instala dependencias desde package-lock.json.
// Funciona en Windows (donde `npm` puede estar bloqueado por la política de
// PowerShell y se necesita `npm.cmd`) y en sistemas POSIX.
import { spawnSync } from 'node:child_process';

const isWindows = process.platform === 'win32';
const npm = isWindows ? 'npm.cmd' : 'npm';

// `npm ci` reemplaza node_modules, así que también funciona si ya existe
// (incluidos los workspaces que antes usaban un junction al repo principal).
const result = spawnSync(npm, ['ci', '--no-audit', '--no-fund'], {
  cwd: process.cwd(),
  stdio: 'inherit',
  shell: isWindows,
});

if (result.error) {
  console.error(`No se pudo ejecutar ${npm}:`, result.error);
  process.exit(1);
}

process.exit(result.status ?? 1);
