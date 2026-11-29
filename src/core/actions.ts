import { MAX_ACTIONS_PER_REPLY, sanitizeListPath, sanitizeRelativePath } from '../fs/path-sandbox';
import type { ProjectFS } from '../fs/project-fs';
import type {
  ActionResult,
  EditPair,
  ListResultPayload,
  ReadResultPayload,
  SaddleAction,
} from './protocol';

export interface DiffLine {
  kind: 'context' | 'add' | 'remove';
  text: string;
}

export interface ActionPreview {
  index: number;
  action: SaddleAction;
  path?: string;
  oldContent: string | null;
  newContent: string | null;
  diff: DiffLine[];
  error?: string;
}

export interface HistoryEntry {
  path: string;
  kind: 'created' | 'overwritten' | 'deleted';
}

export interface HistoryBatch {
  id: string;
  timestamp: string;
  turn: number;
  entries: HistoryEntry[];
}

export interface BatchApplyOutput {
  results: ActionResult[];
  readResults: ReadResultPayload[];
  listResults: ListResultPayload[];
  historyBatch: HistoryBatch | null;
  filesChanged: boolean;
}

function countOccurrences(haystack: string, needle: string): number {
  if (needle.length === 0) return 0;
  let count = 0;
  let idx = 0;
  while (true) {
    const found = haystack.indexOf(needle, idx);
    if (found === -1) break;
    count += 1;
    idx = found + needle.length;
  }
  return count;
}

function findClosestSnippet(haystack: string, needle: string): string {
  const hayLines = haystack.split('\n');
  const firstNeedleLine = (needle.split('\n')[0] ?? '').trim();
  if (!firstNeedleLine) return 'line 1';

  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < hayLines.length; i += 1) {
    const line = hayLines[i]!.trim();
    if (!line) continue;
    let score = 0;
    const minLen = Math.min(line.length, firstNeedleLine.length);
    for (let j = 0; j < minLen; j += 1) {
      if (line[j] === firstNeedleLine[j]) score += 1;
    }
    if (line.includes(firstNeedleLine.slice(0, Math.min(12, firstNeedleLine.length)))) {
      score += 10;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return `line ${bestIdx + 1}: "${(hayLines[bestIdx] ?? '').slice(0, 80)}"`;
}

export function applyEditsToText(original: string, edits: EditPair[]): string {
  const usesCrlf = original.includes('\r\n');
  let working = original.replace(/\r\n/g, '\n');

  for (let i = 0; i < edits.length; i += 1) {
    const pair = edits[i]!;
    const find = pair.find.replace(/\r\n/g, '\n');
    const replace = pair.replace.replace(/\r\n/g, '\n');

    if (find.length === 0) {
      throw new Error(`Edit #${i + 1}: 'find' block cannot be empty.`);
    }

    const matches = countOccurrences(working, find);
    if (matches === 0) {
      const hint = findClosestSnippet(working, find);
      throw new Error(`Edit #${i + 1}: 'find' block matched 0 times (closest at ${hint}).`);
    }
    if (matches > 1) {
      throw new Error(`Edit #${i + 1}: 'find' block matched ${matches} times; must match once.`);
    }

    working = working.replace(find, () => replace);
  }

  return usesCrlf ? working.replace(/\n/g, '\r\n') : working;
}

export function computeLineDiff(oldText: string | null, newText: string | null): DiffLine[] {
  const oldLines = (oldText ?? '').replace(/\r\n/g, '\n').split('\n');
  const newLines = (newText ?? '').replace(/\r\n/g, '\n').split('\n');

  if (oldText === null) {
    return newLines.map((text) => ({ kind: 'add', text }));
  }
  if (newText === null) {
    return oldLines.map((text) => ({ kind: 'remove', text }));
  }

  // Myers-lite LCS diff for readable compact diffs up to typical file sizes.
  const n = oldLines.length;
  const m = newLines.length;
  if (n * m > 200_000) {
    return [
      ...oldLines.slice(0, 40).map((text): DiffLine => ({ kind: 'remove', text })),
      ...newLines.slice(0, 40).map((text): DiffLine => ({ kind: 'add', text })),
    ];
  }

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (oldLines[i] === newLines[j]) {
        dp[i]![j] = dp[i + 1]![j + 1]! + 1;
      } else {
        dp[i]![j] = Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
      }
    }
  }

  const diff: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (oldLines[i] === newLines[j]) {
      diff.push({ kind: 'context', text: oldLines[i]! });
      i += 1;
      j += 1;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      diff.push({ kind: 'remove', text: oldLines[i]! });
      i += 1;
    } else {
      diff.push({ kind: 'add', text: newLines[j]! });
      j += 1;
    }
  }
  while (i < n) {
    diff.push({ kind: 'remove', text: oldLines[i]! });
    i += 1;
  }
  while (j < m) {
    diff.push({ kind: 'add', text: newLines[j]! });
    j += 1;
  }

  return diff;
}

export async function previewActionBatch(
  fs: ProjectFS,
  actions: SaddleAction[],
): Promise<ActionPreview[]> {
  const previews: ActionPreview[] = [];

  for (let idx = 0; idx < actions.length; idx += 1) {
    const action = actions[idx]!;
    if (action.type === 'say' || action.type === 'done') {
      continue;
    }

    if (action.type === 'write') {
      try {
        const clean = sanitizeRelativePath(action.path);
        const exists = await fs.exists(clean);
        const oldContent = exists ? await fs.readText(clean) : null;
        previews.push({
          index: idx,
          action,
          path: clean,
          oldContent,
          newContent: action.content,
          diff: computeLineDiff(oldContent, action.content),
        });
      } catch (err) {
        previews.push({
          index: idx,
          action,
          path: action.path,
          oldContent: null,
          newContent: null,
          diff: [],
          error: err instanceof Error ? err.message : String(err),
        });
      }
      continue;
    }

    if (action.type === 'edit') {
      try {
        const clean = sanitizeRelativePath(action.path);
        const oldContent = await fs.readText(clean);
        const newContent = applyEditsToText(oldContent, action.edits);
        previews.push({
          index: idx,
          action,
          path: clean,
          oldContent,
          newContent,
          diff: computeLineDiff(oldContent, newContent),
        });
      } catch (err) {
        previews.push({
          index: idx,
          action,
          path: action.path,
          oldContent: null,
          newContent: null,
          diff: [],
          error: err instanceof Error ? err.message : String(err),
        });
      }
      continue;
    }

    if (action.type === 'delete') {
      try {
        const clean = sanitizeRelativePath(action.path);
        const oldContent = await fs.readText(clean);
        previews.push({
          index: idx,
          action,
          path: clean,
          oldContent,
          newContent: null,
          diff: computeLineDiff(oldContent, null),
        });
      } catch (err) {
        previews.push({
          index: idx,
          action,
          path: action.path,
          oldContent: null,
          newContent: null,
          diff: [],
          error: err instanceof Error ? err.message : String(err),
        });
      }
      continue;
    }

    previews.push({
      index: idx,
      action,
      path: action.path,
      oldContent: null,
      newContent: null,
      diff: [],
    });
  }

  return previews;
}

export async function applyActionBatch(
  fs: ProjectFS,
  actions: SaddleAction[],
  turn: number,
  approvedIndices?: Set<number>,
): Promise<BatchApplyOutput> {
  if (actions.length > MAX_ACTIONS_PER_REPLY) {
    return {
      results: [
        {
          verb: 'write',
          ok: false,
          reason: `Reply has ${actions.length} actions, exceeding limit of ${MAX_ACTIONS_PER_REPLY}.`,
        },
      ],
      readResults: [],
      listResults: [],
      historyBatch: null,
      filesChanged: false,
    };
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const batchId = `${stamp}-t${turn}`;
  const historyEntries: HistoryEntry[] = [];
  const results: ActionResult[] = [];
  const readResults: ReadResultPayload[] = [];
  const listResults: ListResultPayload[] = [];
  let filesChanged = false;

  const backupOldFile = async (cleanPath: string, kind: 'overwritten' | 'deleted'): Promise<void> => {
    const oldText = await fs.readText(cleanPath);
    await fs.writeInternal(`history/${batchId}/${cleanPath}`, oldText);
    historyEntries.push({ path: cleanPath, kind });
  };

  for (let idx = 0; idx < actions.length; idx += 1) {
    const action = actions[idx]!;
    if (action.type === 'say' || action.type === 'done') {
      continue;
    }

    if (
      approvedIndices &&
      (action.type === 'write' || action.type === 'edit' || action.type === 'delete') &&
      !approvedIndices.has(idx)
    ) {
      results.push({
        verb: action.type,
        path: action.path,
        ok: false,
        reason: 'Rejected by user',
      });
      continue;
    }

    if (action.type === 'write') {
      try {
        const clean = sanitizeRelativePath(action.path);
        const existed = await fs.exists(clean);
        if (existed) {
          await backupOldFile(clean, 'overwritten');
        } else {
          historyEntries.push({ path: clean, kind: 'created' });
        }
        await fs.writeText(clean, action.content);
        filesChanged = true;
        results.push({ verb: 'write', path: clean, ok: true });
      } catch (err) {
        results.push({
          verb: 'write',
          path: action.path,
          ok: false,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
      continue;
    }

    if (action.type === 'edit') {
      try {
        const clean = sanitizeRelativePath(action.path);
        const original = await fs.readText(clean);
        const updated = applyEditsToText(original, action.edits);
        await fs.writeInternal(`history/${batchId}/${clean}`, original);
        historyEntries.push({ path: clean, kind: 'overwritten' });
        await fs.writeText(clean, updated);
        filesChanged = true;
        results.push({ verb: 'edit', path: clean, ok: true });
      } catch (err) {
        results.push({
          verb: 'edit',
          path: action.path,
          ok: false,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
      continue;
    }

    if (action.type === 'delete') {
      try {
        const clean = sanitizeRelativePath(action.path);
        await backupOldFile(clean, 'deleted');
        await fs.delete(clean);
        filesChanged = true;
        results.push({ verb: 'delete', path: clean, ok: true });
      } catch (err) {
        results.push({
          verb: 'delete',
          path: action.path,
          ok: false,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
      continue;
    }

    if (action.type === 'read') {
      try {
        const clean = sanitizeRelativePath(action.path);
        const content = await fs.readText(clean);
        readResults.push({ path: clean, content });
        results.push({ verb: 'read', path: clean, ok: true });
      } catch (err) {
        results.push({
          verb: 'read',
          path: action.path,
          ok: false,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
      continue;
    }

    if (action.type === 'list') {
      try {
        const clean = sanitizeListPath(action.path);
        const entries = await fs.list(clean);
        listResults.push({
          path: clean,
          entries: entries.map((e) => (e.kind === 'directory' ? `${e.path}/` : e.path)),
        });
        results.push({ verb: 'list', path: clean, ok: true });
      } catch (err) {
        results.push({
          verb: 'list',
          path: action.path,
          ok: false,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }
  }

  let historyBatch: HistoryBatch | null = null;
  if (historyEntries.length > 0) {
    historyBatch = {
      id: batchId,
      timestamp: new Date().toISOString(),
      turn,
      entries: historyEntries,
    };
    await fs.writeInternal(`history/${batchId}/_manifest.json`, JSON.stringify(historyBatch, null, 2));
  }

  return {
    results,
    readResults,
    listResults,
    historyBatch,
    filesChanged,
  };
}

export async function listHistoryBatches(fs: ProjectFS): Promise<HistoryBatch[]> {
  const dirs = await fs.listInternal('history');
  const batches: HistoryBatch[] = [];
  for (const dir of dirs) {
    const raw = await fs.readInternal(`history/${dir}/_manifest.json`);
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as HistoryBatch;
      batches.push(parsed);
    } catch {
      // Skip corrupted manifest.
    }
  }
  return batches.reverse();
}

export async function undoHistoryBatch(fs: ProjectFS, batch: HistoryBatch): Promise<void> {
  for (let i = batch.entries.length - 1; i >= 0; i -= 1) {
    const entry = batch.entries[i]!;
    if (entry.kind === 'created') {
      if (await fs.exists(entry.path)) {
        await fs.delete(entry.path);
      }
    } else {
      const backup = await fs.readInternal(`history/${batch.id}/${entry.path}`);
      if (backup !== null) {
        await fs.writeText(entry.path, backup);
      }
    }
  }
}
