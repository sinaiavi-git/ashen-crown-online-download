// Makes the Linux and Mac versions out of the Windows installer. All of the game in it is the same on every system: only the Electron around it differs.
//   node build.mjs <Ashen-Crown-Online-Setup.exe> [folder laid over the game]      FEED=<url> VERSION=<x.y.z> make a test version that updates itself from another address
// Settings for each system: electron/builder.json, which lies in the game itself. Runs on the system it builds for: a Mac version can only be built on a Mac.
import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
const here = import.meta.dirname, [, , setup, over] = process.argv, work = path.resolve('work'), game = path.join(work, 'game'), require = createRequire(import.meta.url);
const run = (cmd, args, o = {}) => execFileSync(cmd, args, { stdio: ['ignore', 'ignore', 'inherit'], ...o });
const zip = ['7zz', '7z', '7za'].find((c) => { try { execFileSync(c, ['i'], { stdio: 'ignore' }); return true; } catch { return false; } }); if (!zip) throw new Error('7-Zip is missing.');
if (!fs.existsSync(game)) {
  const box = path.join(work, 'box'), win = path.join(work, 'win'); fs.mkdirSync(work, { recursive: true });
  run(zip, ['x', '-y', `-o${box}`, path.resolve(setup), '$PLUGINSDIR/app-64.7z']); run(zip, ['x', '-y', `-o${win}`, path.join(box, '$PLUGINSDIR', 'app-64.7z')]);
  require('@electron/asar').extractAll(path.join(win, 'resources', 'app.asar'), game);
  fs.cpSync(path.join(win, 'resources', 'app.asar.unpacked'), game, { recursive: true }); // some of three.js lies only beside the pack
  const exe = fs.readFileSync(path.join(win, 'Ashen Crown Online.exe')).toString('latin1'); fs.writeFileSync(path.join(work, 'electron'), /Electron\/(\d+\.\d+\.\d+)/.exec(exe)[1]); // the same Electron as the Windows version
  fs.rmSync(box, { recursive: true }); fs.rmSync(win, { recursive: true });
}
if (over) fs.cpSync(over, game, { recursive: true });
const file = path.join(game, 'package.json'), pack = JSON.parse(fs.readFileSync(file, 'utf8')), conf = JSON.parse(fs.readFileSync(path.join(game, 'electron', 'builder.json'), 'utf8'));
for (const d of Object.keys(pack.dependencies)) if (!fs.existsSync(path.join(game, 'node_modules', d))) delete pack.dependencies[d]; // what only the world's server needs was left out of the installer
delete pack.devDependencies; if (process.env.VERSION) pack.version = process.env.VERSION; fs.writeFileSync(file, JSON.stringify(pack, null, 2));
conf.electronVersion = fs.readFileSync(path.join(work, 'electron'), 'utf8'); conf.directories = { output: path.resolve(process.env.OUT || 'dist') }; if (process.env.FEED) conf.publish = { provider: 'generic', url: process.env.FEED };
fs.writeFileSync(path.join(work, 'builder.json'), JSON.stringify(conf));
execFileSync(process.execPath, [path.join(here, 'node_modules', 'electron-builder', 'cli.js'), process.platform === 'darwin' ? '--mac' : '--linux', ...(process.env.ONLY || '').split(' ').filter(Boolean), '--projectDir', game, '--config', path.join(work, 'builder.json'), '--publish', 'never'], { stdio: 'inherit', env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } });
