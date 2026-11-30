import { pickOpfsDirectory } from './opfs-fs';
import {
  assertValidTextBytes,
  assertWriteSize,
  sanitizeListPath,
  sanitizeRelativePath,
} from './path-sandbox';

export interface FsEntry {
  name: string;
  path: string;
  kind: 'file' | 'directory';
  size: number;
}

export interface ProjectFS {
  readText(path: string): Promise<string>;
  writeText(path: string, content: string): Promise<void>;
  delete(path: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  list(path: string): Promise<FsEntry[]>;
  tree(maxEntries?: number): Promise<{ entries: FsEntry[]; truncated: boolean }>;
  mkdirp(path: string): Promise<void>;
  stat(path: string): Promise<{ kind: 'file' | 'directory'; size: number }>;
  readInternal(internalPath: string): Promise<string | null>;
  writeInternal(internalPath: string, content: string): Promise<void>;
  listInternal(internalDir: string): Promise<string[]>;
}

const IGNORED_TREE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-test',
  'build',
  '.saddle',
  '.next',
  '.nuxt',
  '.cache',
  'coverage',
  '__pycache__',
  '.venv',
  'artifacts',
  'test-results',
  'playwright-report',
]);

const IGNORED_FILE_NAMES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);

export async function pickProjectDirectory(testFolderName?: string): Promise<FileSystemDirectoryHandle> {
  if (__SADDLE_TEST__) {
    return pickOpfsDirectory(testFolderName);
  }
  const picker = (window as unknown as {
    showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
  }).showDirectoryPicker;
  if (typeof picker !== 'function') {
    throw new Error('File System Access API (showDirectoryPicker) is not supported in this browser.');
  }
  return picker({ mode: 'readwrite' });
}

function splitClean(cleanPath: string): string[] {
  return cleanPath === '.' ? [] : cleanPath.split('/');
}

async function resolveDirHandle(
  root: FileSystemDirectoryHandle,
  segments: string[],
  create: boolean,
): Promise<FileSystemDirectoryHandle> {
  let current = root;
  for (const seg of segments) {
    current = await current.getDirectoryHandle(seg, { create });
  }
  return current;
}

export class DirectoryHandleProjectFS implements ProjectFS {
  constructor(private readonly root: FileSystemDirectoryHandle) {}

  async readText(rawPath: string): Promise<string> {
    const clean = sanitizeRelativePath(rawPath);
    const parts = splitClean(clean);
    const fileName = parts.pop()!;
    const dir = await resolveDirHandle(this.root, parts, false);
    const fileHandle = await dir.getFileHandle(fileName, { create: false });
    const file = await fileHandle.getFile();
    const buf = new Uint8Array(await file.arrayBuffer());
    return assertValidTextBytes(buf, clean);
  }

  async writeText(rawPath: string, content: string): Promise<void> {
    const clean = sanitizeRelativePath(rawPath);
    assertWriteSize(content, clean);
    const parts = splitClean(clean);
    const fileName = parts.pop()!;
    const dir = await resolveDirHandle(this.root, parts, true);
    const fileHandle = await dir.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
  }

  async delete(rawPath: string): Promise<void> {
    const clean = sanitizeRelativePath(rawPath);
    const parts = splitClean(clean);
    const name = parts.pop()!;
    const dir = await resolveDirHandle(this.root, parts, false);
    await dir.removeEntry(name, { recursive: false });
  }

  async exists(rawPath: string): Promise<boolean> {
    try {
      await this.stat(rawPath);
      return true;
    } catch {
      return false;
    }
  }

  async stat(rawPath: string): Promise<{ kind: 'file' | 'directory'; size: number }> {
    const clean = sanitizeListPath(rawPath);
    if (clean === '.') {
      return { kind: 'directory', size: 0 };
    }
    const parts = splitClean(clean);
    const target = parts.pop()!;
    const parent = await resolveDirHandle(this.root, parts, false);
    try {
      const fh = await parent.getFileHandle(target, { create: false });
      const file = await fh.getFile();
      return { kind: 'file', size: file.size };
    } catch {
      await parent.getDirectoryHandle(target, { create: false });
      return { kind: 'directory', size: 0 };
    }
  }

  async mkdirp(rawPath: string): Promise<void> {
    const clean = sanitizeRelativePath(rawPath);
    await resolveDirHandle(this.root, splitClean(clean), true);
  }

  async list(rawPath: string): Promise<FsEntry[]> {
    const clean = sanitizeListPath(rawPath);
    const dir = await resolveDirHandle(this.root, splitClean(clean), false);
    const entries: FsEntry[] = [];
    const iter = (dir as unknown as {
      values(): AsyncIterable<FileSystemHandle>;
    }).values();

    for await (const handle of iter) {
      if (handle.kind === 'file' && IGNORED_FILE_NAMES.has(handle.name)) {
        continue;
      }
      if (handle.kind === 'directory' && handle.name === '.saddle') {
        continue;
      }
      const entryPath = clean === '.' ? handle.name : `${clean}/${handle.name}`;
      if (handle.kind === 'file') {
        const file = await (handle as FileSystemFileHandle).getFile();
        entries.push({ name: handle.name, path: entryPath, kind: 'file', size: file.size });
      } else {
        entries.push({ name: handle.name, path: entryPath, kind: 'directory', size: 0 });
      }
    }

    entries.sort((a, b) => a.path.localeCompare(b.path));
    return entries;
  }

  async tree(maxEntries = 400): Promise<{ entries: FsEntry[]; truncated: boolean }> {
    const entries: FsEntry[] = [];
    let truncated = false;

    const walk = async (dir: FileSystemDirectoryHandle, prefix: string): Promise<void> => {
      if (truncated) return;
      const iter = (dir as unknown as {
        values(): AsyncIterable<FileSystemHandle>;
      }).values();
      const children: FileSystemHandle[] = [];
      for await (const h of iter) {
        children.push(h);
      }
      children.sort((a, b) => a.name.localeCompare(b.name));

      for (const handle of children) {
        if (entries.length >= maxEntries) {
          truncated = true;
          return;
        }
        if (handle.kind === 'directory' && IGNORED_TREE_DIRS.has(handle.name)) {
          continue;
        }
        if (handle.kind === 'file' && IGNORED_FILE_NAMES.has(handle.name)) {
          continue;
        }
        const entryPath = prefix ? `${prefix}/${handle.name}` : handle.name;
        if (handle.kind === 'file') {
          const file = await (handle as FileSystemFileHandle).getFile();
          entries.push({ name: handle.name, path: entryPath, kind: 'file', size: file.size });
        } else {
          entries.push({ name: handle.name, path: entryPath, kind: 'directory', size: 0 });
          await walk(handle as FileSystemDirectoryHandle, entryPath);
        }
      }
    };

    await walk(this.root, '');
    return { entries, truncated };
  }

  async readInternal(internalPath: string): Promise<string | null> {
    try {
      const parts = internalPath.split('/').filter(Boolean);
      const fileName = parts.pop()!;
      const dir = await resolveDirHandle(this.root, ['.saddle', ...parts], false);
      const fh = await dir.getFileHandle(fileName, { create: false });
      const file = await fh.getFile();
      return await file.text();
    } catch {
      return null;
    }
  }

  async writeInternal(internalPath: string, content: string): Promise<void> {
    const parts = internalPath.split('/').filter(Boolean);
    const fileName = parts.pop()!;
    const dir = await resolveDirHandle(this.root, ['.saddle', ...parts], true);
    const fh = await dir.getFileHandle(fileName, { create: true });
    const writable = await fh.createWritable();
    await writable.write(content);
    await writable.close();
  }

  async listInternal(internalDir: string): Promise<string[]> {
    try {
      const parts = internalDir.split('/').filter(Boolean);
      const dir = await resolveDirHandle(this.root, ['.saddle', ...parts], false);
      const names: string[] = [];
      const iter = (dir as unknown as { values(): AsyncIterable<FileSystemHandle> }).values();
      for await (const h of iter) {
        names.push(h.name);
      }
      names.sort();
      return names;
    } catch {
      return [];
    }
  }
}

export class MemoryProjectFS implements ProjectFS {
  private readonly files = new Map<string, string>();
  private readonly dirs = new Set<string>(['.']);
  private readonly internal = new Map<string, string>();

  constructor(initialFiles: Record<string, string> = {}) {
    for (const [k, v] of Object.entries(initialFiles)) {
      const clean = sanitizeRelativePath(k);
      this.files.set(clean, v);
      const parts = clean.split('/');
      parts.pop();
      let acc = '';
      for (const p of parts) {
        acc = acc ? `${acc}/${p}` : p;
        this.dirs.add(acc);
      }
    }
  }

  async readText(rawPath: string): Promise<string> {
    const clean = sanitizeRelativePath(rawPath);
    const val = this.files.get(clean);
    if (val === undefined) {
      throw new Error(`File not found: ${clean}`);
    }
    const bytes = new TextEncoder().encode(val);
    return assertValidTextBytes(bytes, clean);
  }

  async writeText(rawPath: string, content: string): Promise<void> {
    const clean = sanitizeRelativePath(rawPath);
    assertWriteSize(content, clean);
    const parts = clean.split('/');
    parts.pop();
    let acc = '';
    for (const p of parts) {
      acc = acc ? `${acc}/${p}` : p;
      this.dirs.add(acc);
    }
    this.files.set(clean, content);
  }

  async delete(rawPath: string): Promise<void> {
    const clean = sanitizeRelativePath(rawPath);
    if (!this.files.has(clean)) {
      throw new Error(`File not found: ${clean}`);
    }
    this.files.delete(clean);
  }

  async exists(rawPath: string): Promise<boolean> {
    const clean = sanitizeListPath(rawPath);
    return clean === '.' || this.files.has(clean) || this.dirs.has(clean);
  }

  async stat(rawPath: string): Promise<{ kind: 'file' | 'directory'; size: number }> {
    const clean = sanitizeListPath(rawPath);
    if (clean === '.' || this.dirs.has(clean)) {
      return { kind: 'directory', size: 0 };
    }
    const val = this.files.get(clean);
    if (val !== undefined) {
      return { kind: 'file', size: new TextEncoder().encode(val).byteLength };
    }
    throw new Error(`Path not found: ${clean}`);
  }

  async mkdirp(rawPath: string): Promise<void> {
    const clean = sanitizeRelativePath(rawPath);
    const parts = clean.split('/');
    let acc = '';
    for (const p of parts) {
      acc = acc ? `${acc}/${p}` : p;
      this.dirs.add(acc);
    }
  }

  async list(rawPath: string): Promise<FsEntry[]> {
    const clean = sanitizeListPath(rawPath);
    if (!this.dirs.has(clean)) {
      throw new Error(`Directory not found: ${clean}`);
    }
    const seen = new Map<string, FsEntry>();
    const prefix = clean === '.' ? '' : `${clean}/`;

    for (const [filePath, content] of this.files.entries()) {
      if (prefix && !filePath.startsWith(prefix)) continue;
      const rest = prefix ? filePath.slice(prefix.length) : filePath;
      const slashIdx = rest.indexOf('/');
      if (slashIdx === -1) {
        seen.set(rest, {
          name: rest,
          path: filePath,
          kind: 'file',
          size: new TextEncoder().encode(content).byteLength,
        });
      } else {
        const dirName = rest.slice(0, slashIdx);
        const dirPath = prefix ? `${clean}/${dirName}` : dirName;
        if (!seen.has(dirName)) {
          seen.set(dirName, { name: dirName, path: dirPath, kind: 'directory', size: 0 });
        }
      }
    }

    return Array.from(seen.values()).sort((a, b) => a.path.localeCompare(b.path));
  }

  async tree(maxEntries = 400): Promise<{ entries: FsEntry[]; truncated: boolean }> {
    const all: FsEntry[] = [];
    for (const dir of this.dirs) {
      if (dir === '.') continue;
      const segs = dir.split('/');
      if (segs.some((s) => IGNORED_TREE_DIRS.has(s))) continue;
      const name = segs[segs.length - 1]!;
      all.push({ name, path: dir, kind: 'directory', size: 0 });
    }
    for (const [filePath, content] of this.files.entries()) {
      const segs = filePath.split('/');
      const fileName = segs[segs.length - 1]!;
      if (segs.some((s) => IGNORED_TREE_DIRS.has(s)) || IGNORED_FILE_NAMES.has(fileName)) continue;
      all.push({
        name: fileName,
        path: filePath,
        kind: 'file',
        size: new TextEncoder().encode(content).byteLength,
      });
    }
    all.sort((a, b) => a.path.localeCompare(b.path));
    const truncated = all.length > maxEntries;
    return { entries: all.slice(0, maxEntries), truncated };
  }

  async readInternal(internalPath: string): Promise<string | null> {
    return this.internal.get(internalPath) ?? null;
  }

  async writeInternal(internalPath: string, content: string): Promise<void> {
    this.internal.set(internalPath, content);
  }

  async listInternal(internalDir: string): Promise<string[]> {
    const prefix = internalDir.endsWith('/') ? internalDir : `${internalDir}/`;
    const names = new Set<string>();
    for (const key of this.internal.keys()) {
      if (!key.startsWith(prefix)) continue;
      const rest = key.slice(prefix.length);
      const first = rest.split('/')[0];
      if (first) names.add(first);
    }
    return Array.from(names).sort();
  }
}
