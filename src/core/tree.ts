import type { FsEntry, ProjectFS } from '../fs/project-fs';

const LOCKFILE_NAMES = new Set([
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lockb',
  'Cargo.lock',
  'poetry.lock',
  'Gemfile.lock',
]);

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function summarizeTreeEntries(entries: FsEntry[], truncated: boolean): string {
  if (entries.length === 0) {
    return '(empty project)';
  }
  const lines = entries.map((e) => {
    if (e.kind === 'directory') {
      return `${e.path}/`;
    }
    const suffix = LOCKFILE_NAMES.has(e.name) ? ' [lockfile]' : '';
    return `${e.path} (${formatBytes(e.size)})${suffix}`;
  });
  if (truncated) {
    lines.push('... (truncated at 400 entries)');
  }
  return lines.join('\n');
}

export async function buildProjectTreeSummary(fs: ProjectFS, maxEntries = 200): Promise<string> {
  const { entries, truncated } = await fs.tree(maxEntries);
  const full = summarizeTreeEntries(entries, truncated);
  if (full.length <= 8_000) return full;
  return `${full.slice(0, 8_000)}\n... (tree capped — use glob or list to explore more)`;
}
