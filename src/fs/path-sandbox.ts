export const MAX_FILE_BYTES = 1024 * 1024; // 1 MB
export const MAX_ACTIONS_PER_REPLY = 40;
export const MAX_PATH_LENGTH = 512;

const RESERVED_TOP_DIRS = new Set(['.git', '.saddle']);
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/; // eslint-disable-line no-control-regex

export function sanitizeRelativePath(rawPath: string): string {
  if (typeof rawPath !== 'string') {
    throw new Error('Path must be a string.');
  }
  if (rawPath.length === 0) {
    throw new Error('Path cannot be empty.');
  }
  if (rawPath.length > MAX_PATH_LENGTH) {
    throw new Error(`Path exceeds maximum length of ${MAX_PATH_LENGTH} characters.`);
  }
  if (CONTROL_CHAR_RE.test(rawPath)) {
    throw new Error('Path contains NUL or control characters.');
  }
  if (rawPath.includes('\\')) {
    throw new Error('Backslashes are not allowed in paths; use forward slashes.');
  }
  if (rawPath.startsWith('/')) {
    throw new Error('Absolute paths are not allowed.');
  }
  if (/^[a-zA-Z]:/.test(rawPath)) {
    throw new Error('Drive-letter paths are not allowed.');
  }

  const segments = rawPath.split('/');
  for (const seg of segments) {
    if (seg.length === 0) {
      throw new Error(`Path contains empty segment: "${rawPath}".`);
    }
    if (seg === '.' || seg === '..') {
      throw new Error(`Path segment "${seg}" is not allowed: "${rawPath}".`);
    }
    if (seg.length > 255) {
      throw new Error(`Path segment exceeds 255 characters: "${seg}".`);
    }
  }

  const first = segments[0]!;
  if (RESERVED_TOP_DIRS.has(first)) {
    throw new Error(`Access to "${first}/" is forbidden.`);
  }

  return segments.join('/');
}

export function sanitizeListPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed === '' || trimmed === '.') {
    return '.';
  }
  return sanitizeRelativePath(trimmed.replace(/\/+$/, ''));
}

export function assertValidTextBytes(bytes: Uint8Array, filePath: string): string {
  if (bytes.byteLength > MAX_FILE_BYTES) {
    throw new Error(`File "${filePath}" exceeds 1 MB limit (${bytes.byteLength} bytes).`);
  }
  for (let i = 0; i < bytes.byteLength; i += 1) {
    if (bytes[i] === 0) {
      throw new Error(`File "${filePath}" appears to be binary (contains NUL byte).`);
    }
  }
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    return decoder.decode(bytes);
  } catch {
    throw new Error(`File "${filePath}" is not valid UTF-8 text.`);
  }
}

export function assertWriteSize(content: string, filePath: string): void {
  const bytes = new TextEncoder().encode(content);
  if (bytes.byteLength > MAX_FILE_BYTES) {
    throw new Error(`Content for "${filePath}" exceeds 1 MB limit (${bytes.byteLength} bytes).`);
  }
}
