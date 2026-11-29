import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');
const artifactsDir = path.join(rootDir, 'artifacts');
const pkg = JSON.parse(await fs.readFile(path.join(rootDir, 'package.json'), 'utf8'));
const zipName = `saddle-v${pkg.version}.zip`;
const outZip = path.join(artifactsDir, zipName);

await fs.mkdir(artifactsDir, { recursive: true });
await fs.rm(outZip, { force: true });

execFileSync('zip', ['-r', '-q', outZip, '.'], { cwd: distDir, stdio: 'inherit' });
console.log(`Packaged ${path.relative(rootDir, outZip)}`);
