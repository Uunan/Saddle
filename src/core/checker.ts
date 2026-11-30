import { sanitizeListPath, sanitizeRelativePath } from '../fs/path-sandbox';
import type { ProjectFS } from '../fs/project-fs';

export function resolveLocalAssetRef(baseFilePath: string, rawRef: string): string | null {
  const trimmed = rawRef.trim();
  if (
    !trimmed ||
    trimmed.startsWith('#') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('//')
  ) {
    return null;
  }
  const cleanRef = trimmed.split(/[?#]/)[0] ?? '';
  if (!cleanRef) return null;

  if (cleanRef.startsWith('/')) {
    return sanitizeRelativePath(cleanRef.replace(/^\/+/, ''));
  }

  const baseParts = baseFilePath.split('/');
  baseParts.pop();
  for (const seg of cleanRef.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (baseParts.length === 0) {
        throw new Error(`Reference "${rawRef}" escapes project root.`);
      }
      baseParts.pop();
    } else {
      baseParts.push(seg);
    }
  }
  return sanitizeRelativePath(baseParts.join('/'));
}

function checkDelimiters(
  text: string,
  filePath: string,
  opts: { allowRegexHint?: boolean; allowBackticks?: boolean },
): string[] {
  const issues: string[] = [];
  const stack: Array<{ ch: string; line: number }> = [];
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const closers: Record<string, string> = { ')': '(', ']': '[', '}': '{' };

  let line = 1;
  let mode: 'code' | 'single' | 'double' | 'template' | 'line_comment' | 'block_comment' = 'code';

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    const next = text[i + 1] ?? '';

    if (ch === '\n') {
      line += 1;
      if (mode === 'line_comment') mode = 'code';
      if (mode === 'single' || mode === 'double') {
        issues.push(`${filePath}:${line - 1}: Unterminated string literal.`);
        mode = 'code';
      }
      continue;
    }

    if (mode === 'line_comment') continue;

    if (mode === 'block_comment') {
      if (ch === '*' && next === '/') {
        mode = 'code';
        i += 1;
      }
      continue;
    }

    if (mode === 'single' || mode === 'double' || mode === 'template') {
      if (ch === '\\') {
        i += 1;
        continue;
      }
      if (
        (mode === 'single' && ch === "'") ||
        (mode === 'double' && ch === '"') ||
        (mode === 'template' && ch === '`')
      ) {
        mode = 'code';
      }
      continue;
    }

    if (ch === '/' && next === '*') {
      mode = 'block_comment';
      i += 1;
      continue;
    }
    if (opts.allowRegexHint && ch === '/' && next === '/') {
      mode = 'line_comment';
      i += 1;
      continue;
    }
    if (ch === "'") {
      mode = 'single';
      continue;
    }
    if (ch === '"') {
      mode = 'double';
      continue;
    }
    if (opts.allowBackticks && ch === '`') {
      mode = 'template';
      continue;
    }

    if (ch in pairs) {
      stack.push({ ch, line });
    } else if (ch in closers) {
      const top = stack.pop();
      if (!top || top.ch !== closers[ch]) {
        issues.push(`${filePath}:${line}: Unexpected closing '${ch}'.`);
        return issues;
      }
    }
  }

  if (mode === 'block_comment') {
    issues.push(`${filePath}:${line}: Unterminated block comment.`);
  } else if (mode === 'single' || mode === 'double' || mode === 'template') {
    issues.push(`${filePath}:${line}: Unterminated string/template literal.`);
  } else if (stack.length > 0) {
    const unclosed = stack[stack.length - 1]!;
    issues.push(`${filePath}:${unclosed.line}: Unclosed '${unclosed.ch}'.`);
  }

  return issues;
}

async function checkHtmlFile(fs: ProjectFS, filePath: string, text: string): Promise<string[]> {
  const issues: string[] = [];
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(text, 'text/html');
    const refs: string[] = [];
    for (const el of Array.from(doc.querySelectorAll('script[src], link[href], img[src]'))) {
      const attr = el.hasAttribute('src') ? el.getAttribute('src') : el.getAttribute('href');
      if (attr) refs.push(attr);
    }
    for (const ref of refs) {
      try {
        const resolved = resolveLocalAssetRef(filePath, ref);
        if (resolved && !(await fs.exists(resolved))) {
          issues.push(`${filePath}: Referenced local asset "${ref}" (resolved: "${resolved}") does not exist.`);
        }
      } catch (err) {
        issues.push(`${filePath}: Invalid local asset ref "${ref}": ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  return issues;
}

async function checkSingleFile(fs: ProjectFS, filePath: string): Promise<string[]> {
  let text: string;
  try {
    text = await fs.readText(filePath);
  } catch {
    return [];
  }

  const lower = filePath.toLowerCase();
  if (lower.endsWith('.json')) {
    try {
      JSON.parse(text);
      return [];
    } catch (err) {
      return [`${filePath}: Invalid JSON - ${err instanceof Error ? err.message : String(err)}`];
    }
  }

  if (lower.endsWith('.css')) {
    return checkDelimiters(text, filePath, { allowRegexHint: false, allowBackticks: false });
  }

  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return checkDelimiters(text, filePath, { allowRegexHint: true, allowBackticks: true });
  }

  if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    return checkHtmlFile(fs, filePath, text);
  }

  return [];
}

export async function runStaticChecks(
  fs: ProjectFS,
  rawTarget = '.',
): Promise<{ path: string; issues: string[] }> {
  const cleanTarget = sanitizeListPath(rawTarget);
  const stat = await fs.stat(cleanTarget);
  const issues: string[] = [];

  if (stat.kind === 'file') {
    issues.push(...(await checkSingleFile(fs, cleanTarget)));
    return { path: cleanTarget, issues };
  }

  const { entries } = await fs.tree(1000);
  const prefix = cleanTarget === '.' ? '' : `${cleanTarget}/`;
  const files = entries.filter(
    (e) => e.kind === 'file' && (!prefix || e.path.startsWith(prefix)),
  );

  for (const file of files) {
    issues.push(...(await checkSingleFile(fs, file.path)));
    if (issues.length >= 50) break;
  }

  return { path: cleanTarget, issues };
}
