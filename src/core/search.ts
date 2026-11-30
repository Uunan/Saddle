import { sanitizeGlobPattern, sanitizeListPath } from '../fs/path-sandbox';
import type { ProjectFS } from '../fs/project-fs';

const MAX_GREP_FILE_BYTES = 256 * 1024;
const MAX_LINE_CHARS = 220;

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function globToRegExp(pattern: string): RegExp {
  let re = '^';
  let i = 0;

  while (i < pattern.length) {
    const ch = pattern[i]!;
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          re += '(?:.+/)?';
          i += 3;
        } else {
          re += '.*';
          i += 2;
        }
      } else {
        re += '[^/]*';
        i += 1;
      }
      continue;
    }
    if (ch === '?') {
      re += '[^/]';
      i += 1;
      continue;
    }
    if (ch === '{') {
      const closeIdx = pattern.indexOf('}', i + 1);
      if (closeIdx !== -1) {
        const inner = pattern.slice(i + 1, closeIdx);
        const parts = inner.split(',').map((p) => escapeRegExp(p.trim()));
        re += `(?:${parts.join('|')})`;
        i = closeIdx + 1;
        continue;
      }
    }
    re += escapeRegExp(ch);
    i += 1;
  }

  re += '$';
  return new RegExp(re);
}

export async function globFiles(
  fs: ProjectFS,
  rawPattern: string,
  maxResults = 200,
): Promise<{ pattern: string; matches: string[]; truncated: boolean }> {
  const cleanPattern = sanitizeGlobPattern(rawPattern);
  const re = globToRegExp(cleanPattern);
  const { entries } = await fs.tree(5000);

  const matches: string[] = [];
  let truncated = false;
  for (const entry of entries) {
    if (entry.kind !== 'file') continue;
    if (re.test(entry.path)) {
      if (matches.length >= maxResults) {
        truncated = true;
        break;
      }
      matches.push(entry.path);
    }
  }
  return { pattern: cleanPattern, matches, truncated };
}

function compileSearchPattern(raw: string, caseInsensitive?: boolean): RegExp {
  const flags = caseInsensitive ? 'i' : '';
  try {
    return new RegExp(raw, flags);
  } catch {
    return new RegExp(escapeRegExp(raw), flags);
  }
}

export async function grepFiles(
  fs: ProjectFS,
  opts: {
    pattern: string;
    path?: string;
    caseInsensitive?: boolean;
    maxMatches?: number;
  },
): Promise<{ pattern: string; path?: string; matches: string[]; truncated: boolean }> {
  if (!opts.pattern) {
    throw new Error('Grep pattern cannot be empty.');
  }
  const maxMatches = opts.maxMatches ?? 100;
  const re = compileSearchPattern(opts.pattern, opts.caseInsensitive);
  const cleanScope = opts.path ? sanitizeListPath(opts.path) : '.';

  let candidateFiles: string[] = [];
  if (cleanScope !== '.') {
    const stat = await fs.stat(cleanScope);
    if (stat.kind === 'file') {
      candidateFiles = [cleanScope];
    } else {
      const { entries } = await fs.tree(5000);
      const prefix = `${cleanScope}/`;
      candidateFiles = entries
        .filter((e) => e.kind === 'file' && e.size <= MAX_GREP_FILE_BYTES && e.path.startsWith(prefix))
        .map((e) => e.path);
    }
  } else {
    const { entries } = await fs.tree(5000);
    candidateFiles = entries
      .filter((e) => e.kind === 'file' && e.size <= MAX_GREP_FILE_BYTES)
      .map((e) => e.path);
  }

  const matches: string[] = [];
  let truncated = false;

  for (const filePath of candidateFiles) {
    let text: string;
    try {
      text = await fs.readText(filePath);
    } catch {
      continue;
    }

    const lines = text.replace(/\r\n/g, '\n').split('\n');
    for (let idx = 0; idx < lines.length; idx += 1) {
      const line = lines[idx] ?? '';
      if (re.test(line)) {
        if (matches.length >= maxMatches) {
          truncated = true;
          return {
            pattern: opts.pattern,
            path: opts.path ? cleanScope : undefined,
            matches,
            truncated,
          };
        }
        const trimmed = line.length > MAX_LINE_CHARS ? `${line.slice(0, MAX_LINE_CHARS)}...` : line;
        matches.push(`${filePath}:${idx + 1}: ${trimmed}`);
      }
    }
  }

  return {
    pattern: opts.pattern,
    path: opts.path ? cleanScope : undefined,
    matches,
    truncated,
  };
}

export function sliceFileLines(
  content: string,
  start?: number,
  end?: number,
): {
  content: string;
  startLine?: number;
  endLine?: number;
  totalLines: number;
  truncated: boolean;
} {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const totalLines = lines.length;
  if (typeof start !== 'number' && typeof end !== 'number') {
    return { content, totalLines, truncated: false };
  }

  const startLine = Math.max(1, start ?? 1);
  const endLine = Math.min(totalLines, end ?? Math.min(totalLines, startLine + 199));
  if (startLine > totalLines || endLine < startLine) {
    return {
      content: '',
      startLine,
      endLine: Math.max(startLine, endLine),
      totalLines,
      truncated: false,
    };
  }

  return {
    content: lines.slice(startLine - 1, endLine).join('\n'),
    startLine,
    endLine,
    totalLines,
    truncated: startLine > 1 || endLine < totalLines,
  };
}

export async function summarizePackageJson(fs: ProjectFS): Promise<string | undefined> {
  try {
    if (!(await fs.exists('package.json'))) return undefined;
    const raw = await fs.readText('package.json');
    const pkg = JSON.parse(raw) as Record<string, unknown>;
    const lines: string[] = [];
    if (typeof pkg.name === 'string') {
      lines.push(`name: ${pkg.name}`);
    }
    if (typeof pkg.scripts === 'object' && pkg.scripts !== null) {
      const scriptEntries = Object.entries(pkg.scripts as Record<string, unknown>)
        .filter(([, v]) => typeof v === 'string')
        .slice(0, 12)
        .map(([k, v]) => `${k}: "${String(v)}"`);
      if (scriptEntries.length > 0) {
        lines.push(`scripts: { ${scriptEntries.join(', ')} }`);
      }
    }
    const deps =
      typeof pkg.dependencies === 'object' && pkg.dependencies !== null
        ? Object.keys(pkg.dependencies as Record<string, unknown>).slice(0, 15)
        : [];
    const devDeps =
      typeof pkg.devDependencies === 'object' && pkg.devDependencies !== null
        ? Object.keys(pkg.devDependencies as Record<string, unknown>).slice(0, 15)
        : [];
    if (deps.length > 0) lines.push(`dependencies: ${deps.join(', ')}`);
    if (devDeps.length > 0) lines.push(`devDependencies: ${devDeps.join(', ')}`);
    return lines.length > 0 ? lines.join('\n') : undefined;
  } catch {
    return undefined;
  }
}
