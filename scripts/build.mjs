import fs from 'node:fs/promises';
import path from 'node:path';
import { build } from 'vite';

const isTest = process.argv.includes('--test');
const isWatch = process.argv.includes('--watch');

const rootDir = process.cwd();
const outDir = path.join(rootDir, isTest ? 'dist-test' : 'dist');

async function writeManifest() {
  const raw = await fs.readFile(path.join(rootDir, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(raw);

  if (isTest && Array.isArray(manifest.content_scripts)) {
    for (const cs of manifest.content_scripts) {
      if (Array.isArray(cs.matches) && !cs.matches.includes('http://localhost/*')) {
        cs.matches.push('http://localhost/*');
      }
    }
  }

  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  const iconsSrc = path.join(rootDir, 'icons');
  try {
    const stat = await fs.stat(iconsSrc);
    if (stat.isDirectory()) {
      const iconsDest = path.join(outDir, 'icons');
      await fs.mkdir(iconsDest, { recursive: true });
      const files = await fs.readdir(iconsSrc);
      for (const file of files) {
        if (file.endsWith('.png')) {
          await fs.copyFile(path.join(iconsSrc, file), path.join(iconsDest, file));
        }
      }
    }
  } catch {
    // Icons are generated in milestone 8; ignore when absent.
  }
}

function makeConfig(entryName, entryPath, format) {
  return {
    configFile: false,
    logLevel: 'warn',
    esbuild: {
      jsx: 'automatic',
      jsxImportSource: 'preact',
    },
    define: {
      __SADDLE_TEST__: JSON.stringify(isTest),
    },
    build: {
      outDir,
      emptyOutDir: false,
      assetsInlineLimit: 32768,
      sourcemap: isTest ? 'inline' : false,
      minify: !isTest,
      watch: isWatch ? {} : null,
      lib: {
        entry: path.join(rootDir, entryPath),
        name: `saddle_${entryName}`,
        formats: [format],
        fileName: () => `${entryName}.js`,
      },
      rollupOptions: {
        output: {
          inlineDynamicImports: true,
        },
      },
    },
  };
}

async function main() {
  await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });
  await writeManifest();

  await build(makeConfig('background', 'src/background/index.ts', 'es'));
  await build(makeConfig('content', 'src/content/index.ts', 'iife'));

  console.log(`Built Saddle (${isTest ? 'test' : 'prod'}) -> ${path.relative(rootDir, outDir)}/`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
