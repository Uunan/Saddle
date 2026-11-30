export const MAX_READ_BYTES = 200 * 1024;
export const MAX_RUN_OUTPUT_BYTES = 24 * 1024;
export const EXAMPLE_NONCE = '000000';

export type TodoStatus = 'pending' | 'in_progress' | 'completed';

export interface TodoItem {
  content: string;
  status: TodoStatus;
}

export interface EditPair {
  find: string;
  replace: string;
}

export type SaddleAction =
  | { type: 'say'; text: string }
  | { type: 'write'; path: string; content: string }
  | { type: 'edit'; path: string; edits: EditPair[]; replaceAll?: boolean }
  | { type: 'delete'; path: string }
  | { type: 'move'; from: string; to: string }
  | { type: 'mkdir'; path: string }
  | { type: 'read'; path: string; start?: number; end?: number }
  | { type: 'list'; path: string }
  | { type: 'glob'; pattern: string }
  | { type: 'grep'; pattern: string; path?: string; caseInsensitive?: boolean }
  | { type: 'check'; path?: string }
  | { type: 'run'; cmd: string }
  | { type: 'todowrite'; items: TodoItem[] }
  | { type: 'done' };

export interface ActionResult {
  verb: SaddleAction['type'];
  path?: string;
  ok: boolean;
  reason?: string;
}

export interface ReadResultPayload {
  path: string;
  content: string;
  truncated?: boolean;
  startLine?: number;
  endLine?: number;
  totalLines?: number;
}

export interface ListResultPayload {
  path: string;
  entries: string[];
}

export interface GlobResultPayload {
  pattern: string;
  matches: string[];
  truncated?: boolean;
}

export interface GrepResultPayload {
  pattern: string;
  path?: string;
  matches: string[];
  truncated?: boolean;
}

export interface CheckResultPayload {
  path: string;
  issues: string[];
}

export interface RunResultPayload {
  cmd: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut?: boolean;
}

export function generateNonce(): string {
  const bytes = new Uint8Array(3);
  while (true) {
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < 3; i += 1) {
        bytes[i] = Math.floor(Math.random() * 256);
      }
    }
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    if (hex !== EXAMPLE_NONCE) {
      return hex;
    }
  }
}

export function capReadContent(content: string, maxBytes = MAX_READ_BYTES): {
  text: string;
  truncated: boolean;
} {
  const encoder = new TextEncoder();
  const encoded = encoder.encode(content);
  if (encoded.byteLength <= maxBytes) {
    return { text: content, truncated: false };
  }
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const sliced = decoder.decode(encoded.subarray(0, maxBytes));
  return {
    text: `${sliced}\n[truncated]`,
    truncated: true,
  };
}

export function formatFeedbackMessage(params: {
  nextNonce: string;
  results: ActionResult[];
  readResults?: ReadResultPayload[];
  listResults?: ListResultPayload[];
  globResults?: GlobResultPayload[];
  grepResults?: GrepResultPayload[];
  checkResults?: CheckResultPayload[];
  runResults?: RunResultPayload[];
  truncatedNotice?: boolean;
  treeText?: string;
  extraNotice?: string;
}): string {
  const {
    nextNonce,
    results,
    readResults = [],
    listResults = [],
    globResults = [],
    grepResults = [],
    checkResults = [],
    runResults = [],
    truncatedNotice,
    treeText,
    extraNotice,
  } = params;
  const lines: string[] = [];

  lines.push('<system-update>');
  lines.push('Action execution results:');
  if (results.length === 0) {
    lines.push('- (no filesystem actions executed)');
  } else {
    for (const r of results) {
      const target = r.path ? ` path=${r.path}` : '';
      if (r.ok) {
        lines.push(`- ${r.verb}${target}: ok${r.reason ? ` (${r.reason})` : ''}`);
      } else {
        lines.push(`- ${r.verb}${target}: FAILED - ${r.reason ?? 'unknown error'}`);
      }
    }
  }

  if (truncatedNotice) {
    lines.push('');
    lines.push(
      'Your previous reply was truncated before the `end` directive. Continue from the last complete directive.',
    );
  }

  const totalReadBudget = 24_000;
  const perReadBudget =
    readResults.length > 0
      ? Math.max(2_500, Math.floor(totalReadBudget / readResults.length))
      : MAX_READ_BYTES;

  for (const read of readResults) {
    const capped = capReadContent(read.content, perReadBudget);
    const marker =
      capped.truncated
        ? '\n[truncated to fit chat message limit — use read path=... start=<line> end=<line> for more]'
        : read.truncated
          ? '\n[truncated]'
          : '';
    const rangeAttr =
      typeof read.startLine === 'number' && typeof read.endLine === 'number'
        ? ` lines=${read.startLine}-${read.endLine}${typeof read.totalLines === 'number' ? ` total=${read.totalLines}` : ''}`
        : '';
    lines.push('');
    lines.push(`@@${nextNonce} read-result path=${read.path}${rangeAttr}`);
    lines.push(`${capped.text}${marker}`);
    lines.push(`@@${nextNonce} end-result`);
  }

  for (const list of listResults) {
    lines.push('');
    lines.push(`@@${nextNonce} list-result path=${list.path}`);
    lines.push(list.entries.length > 0 ? list.entries.join('\n') : '(empty)');
    lines.push(`@@${nextNonce} end-result`);
  }

  for (const globRes of globResults) {
    lines.push('');
    lines.push(`@@${nextNonce} glob-result pattern=${globRes.pattern}`);
    const body = globRes.matches.length > 0 ? globRes.matches.join('\n') : '(no matches)';
    lines.push(globRes.truncated ? `${body}\n[truncated]` : body);
    lines.push(`@@${nextNonce} end-result`);
  }

  for (const grepRes of grepResults) {
    lines.push('');
    const scope = grepRes.path ? ` path=${grepRes.path}` : '';
    lines.push(`@@${nextNonce} grep-result pattern=${JSON.stringify(grepRes.pattern)}${scope}`);
    const body = grepRes.matches.length > 0 ? grepRes.matches.join('\n') : '(no matches)';
    lines.push(grepRes.truncated ? `${body}\n[truncated]` : body);
    lines.push(`@@${nextNonce} end-result`);
  }

  for (const checkRes of checkResults) {
    lines.push('');
    lines.push(`@@${nextNonce} check-result path=${checkRes.path}`);
    lines.push(checkRes.issues.length > 0 ? checkRes.issues.join('\n') : 'no issues found');
    lines.push(`@@${nextNonce} end-result`);
  }

  for (const runRes of runResults) {
    const outCapped = capReadContent(runRes.stdout, MAX_RUN_OUTPUT_BYTES).text;
    const errCapped = capReadContent(runRes.stderr, MAX_RUN_OUTPUT_BYTES).text;
    lines.push('');
    lines.push(
      `@@${nextNonce} run-result cmd=${JSON.stringify(runRes.cmd)} exit=${runRes.exitCode ?? 'null'} durationMs=${runRes.durationMs}${runRes.timedOut ? ' timedOut=true' : ''}`,
    );
    if (outCapped) {
      lines.push('[stdout]');
      lines.push(outCapped);
    }
    if (errCapped) {
      lines.push('[stderr]');
      lines.push(errCapped);
    }
    if (!outCapped && !errCapped) {
      lines.push('(no output)');
    }
    lines.push(`@@${nextNonce} end-result`);
  }

  if (treeText) {
    lines.push('');
    lines.push('Updated project tree:');
    lines.push(treeText);
  }

  if (extraNotice) {
    lines.push('');
    lines.push(extraNotice);
  } else {
    lines.push('');
    lines.push(
      `Reminder: Reply with exactly one \`\`\`\`\`saddle block using Nonce: ${nextNonce}, ending with @@${nextNonce} end. Continue with next actions or finish with @@${nextNonce} done.`,
    );
  }
  lines.push('</system-update>');

  return lines.join('\n');
}
