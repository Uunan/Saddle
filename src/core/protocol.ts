export const MAX_READ_BYTES = 200 * 1024;

export interface EditPair {
  find: string;
  replace: string;
}

export type SaddleAction =
  | { type: 'say'; text: string }
  | { type: 'write'; path: string; content: string }
  | { type: 'edit'; path: string; edits: EditPair[] }
  | { type: 'delete'; path: string }
  | { type: 'read'; path: string }
  | { type: 'list'; path: string }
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
}

export interface ListResultPayload {
  path: string;
  entries: string[];
}

export function generateNonce(): string {
  const bytes = new Uint8Array(3);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 3; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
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
  truncatedNotice?: boolean;
  treeText?: string;
}): string {
  const { nextNonce, results, readResults = [], listResults = [], truncatedNotice, treeText } = params;
  const lines: string[] = [];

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

  for (const read of readResults) {
    const capped = capReadContent(read.content);
    const marker = read.truncated && !capped.truncated ? '\n[truncated]' : '';
    lines.push('');
    lines.push(`@@${nextNonce} read-result path=${read.path}`);
    lines.push(`${capped.text}${marker}`);
    lines.push(`@@${nextNonce} end-result`);
  }

  for (const list of listResults) {
    lines.push('');
    lines.push(`@@${nextNonce} list-result path=${list.path}`);
    lines.push(list.entries.length > 0 ? list.entries.join('\n') : '(empty)');
    lines.push(`@@${nextNonce} end-result`);
  }

  if (treeText) {
    lines.push('');
    lines.push('Updated project tree:');
    lines.push(treeText);
  }

  lines.push('');
  lines.push(
    `Reminder: Reply with exactly one \`\`\`\`\`saddle block using Nonce: ${nextNonce}, ending with @@${nextNonce} end. Continue with next actions or finish with @@${nextNonce} done.`,
  );

  return lines.join('\n');
}
