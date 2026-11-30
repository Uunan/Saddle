import { EXAMPLE_NONCE, type EditPair, type SaddleAction, type TodoItem, type TodoStatus } from './protocol';

export interface ParseResult {
  actions: SaddleAction[];
  errors: string[];
  warnings: string[];
  truncated: boolean;
  hasProtocolBlock: boolean;
  usedNonce: string | null;
}

export type ParseInput = string | { text: string; codeBlocks?: string[] };

const DIRECTIVE_RE =
  /^[ \t]*@@[ \t]*([0-9a-fA-F]{4,12}):?(?:[ \t]+([a-zA-Z_-]+)(?:[ \t]+(.*))?)?$/;
const NONCELESS_DIRECTIVE_RE = /^[ \t]*@@([a-zA-Z_-]+)(?:[ \t]+(.*))?$/;
const KNOWN_VERBS = new Set([
  'say',
  'write',
  'edit',
  'find',
  'replace',
  'delete',
  'move',
  'mkdir',
  'read',
  'list',
  'glob',
  'grep',
  'check',
  'todowrite',
  'run',
  'done',
  'end',
]);

function normalizeLineEndings(input: string): string {
  return input.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function cleanDirectiveLine(line: string): string {
  return line
    .replace(/\u00a0/g, ' ')
    .replace(/[\u200b\ufeff]/g, '')
    .replace(/[ \t]+$/g, '');
}

function extractSaddleFences(text: string): Array<{ content: string; warnings: string[] }> {
  const lines = text.split('\n');
  const found: Array<{ content: string; warnings: string[] }> = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = cleanDirectiveLine(lines[i] ?? '').trimStart();
    const openMatch = line.match(/^(`{3,})\s*saddle\b/i);
    if (!openMatch) continue;

    const warnings: string[] = [];
    const fenceLen = openMatch[1]!.length;
    if (fenceLen < 5) {
      warnings.push(`Expected at least 5 backticks for saddle fence, got ${fenceLen}.`);
    }

    const body: string[] = [];
    let closed = false;
    let endIdx = lines.length;
    for (let j = i + 1; j < lines.length; j += 1) {
      const candidate = cleanDirectiveLine(lines[j] ?? '').trim();
      const closeMatch = candidate.match(/^(`{3,})$/);
      if (closeMatch && closeMatch[1]!.length >= fenceLen) {
        closed = true;
        endIdx = j;
        break;
      }
      body.push(lines[j] ?? '');
    }

    if (!closed) {
      warnings.push('Closing fence for saddle block is missing.');
    }

    found.push({ content: body.join('\n'), warnings });
    i = endIdx;
  }

  return found;
}

function parseKvArgs(argText: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!argText) return result;
  const s = argText.trim();
  let i = 0;

  while (i < s.length) {
    while (i < s.length && /\s/.test(s[i]!)) i += 1;
    if (i >= s.length) break;

    const eqIdx = s.indexOf('=', i);
    if (eqIdx === -1) break;
    const key = s.slice(i, eqIdx).trim();
    if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(key)) break;

    i = eqIdx + 1;
    while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i += 1;
    if (i >= s.length) {
      result[key] = '';
      break;
    }

    const quote = s[i]!;
    if (quote === '"' || quote === "'") {
      i += 1;
      let val = '';
      while (i < s.length && s[i] !== quote) {
        if (s[i] === '\\' && i + 1 < s.length && (s[i + 1] === quote || s[i + 1] === '\\')) {
          val += s[i + 1]!;
          i += 2;
        } else {
          val += s[i]!;
          i += 1;
        }
      }
      if (i < s.length && s[i] === quote) i += 1;
      result[key] = val;
    } else {
      let end = i;
      while (end < s.length && !/\s/.test(s[end]!)) end += 1;
      result[key] = s.slice(i, end);
      i = end;
    }
  }

  return result;
}

function parsePathArg(argText: string | undefined): string | null {
  const kv = parseKvArgs(argText);
  return kv.path && kv.path.length > 0 ? kv.path : null;
}

function parsePositiveInt(val: string | undefined): number | undefined {
  if (!val) return undefined;
  const num = Number(val);
  if (!Number.isInteger(num) || num <= 0) return undefined;
  return num;
}

function detectActiveNonce(
  lines: string[],
  expectedNonce: string,
): {
  activeNonce: string | null;
  warning: string | null;
} {
  const expectedLower = expectedNonce.toLowerCase();
  let firstAltNonce: string | null = null;

  for (const rawLine of lines) {
    const cleaned = cleanDirectiveLine(rawLine);
    const match = cleaned.match(DIRECTIVE_RE);
    if (!match) continue;
    const nonce = match[1]!.toLowerCase();
    const verb = (match[2] ?? '').toLowerCase();
    if (!KNOWN_VERBS.has(verb)) continue;
    if (nonce === EXAMPLE_NONCE) continue;

    if (nonce === expectedLower) {
      return { activeNonce: expectedLower, warning: null };
    }
    if (firstAltNonce === null) {
      firstAltNonce = nonce;
    }
  }

  if (firstAltNonce !== null) {
    return {
      activeNonce: firstAltNonce,
      warning: `Model used nonce @@${firstAltNonce} instead of expected @@${expectedLower}.`,
    };
  }

  return { activeNonce: null, warning: null };
}

function pickBestCandidate(
  candidates: Array<{ content: string; warnings: string[] }>,
  expectedNonce: string,
): { content: string; warnings: string[] } | null {
  if (candidates.length === 0) return null;
  const expectedLower = expectedNonce.toLowerCase();

  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const c = candidates[i]!;
    const detected = detectActiveNonce(c.content.split('\n'), expectedNonce);
    if (detected.activeNonce === expectedLower) {
      return c;
    }
  }
  for (let i = candidates.length - 1; i >= 0; i -= 1) {
    const c = candidates[i]!;
    const detected = detectActiveNonce(c.content.split('\n'), expectedNonce);
    if (detected.activeNonce !== null) {
      return c;
    }
  }
  return candidates[candidates.length - 1] ?? null;
}

function selectSourceText(
  input: ParseInput,
  expectedNonce: string,
): {
  source: string;
  warnings: string[];
  fromBlock: boolean;
} {
  if (typeof input === 'string') {
    const normalized = normalizeLineEndings(input);
    const fenced = pickBestCandidate(extractSaddleFences(normalized), expectedNonce);
    if (fenced) {
      return { source: fenced.content, warnings: fenced.warnings, fromBlock: true };
    }
    return { source: normalized, warnings: [], fromBlock: false };
  }

  const normalizedText = normalizeLineEndings(input.text);
  const fenced = pickBestCandidate(extractSaddleFences(normalizedText), expectedNonce);
  if (fenced) {
    return { source: fenced.content, warnings: fenced.warnings, fromBlock: true };
  }

  if (input.codeBlocks && input.codeBlocks.length > 0) {
    const blockCandidates = input.codeBlocks
      .map((raw) => ({ content: normalizeLineEndings(raw), warnings: [] as string[] }))
      .filter((b) => detectActiveNonce(b.content.split('\n'), expectedNonce).activeNonce !== null);
    const bestBlock = pickBestCandidate(blockCandidates, expectedNonce);
    if (bestBlock) {
      return { source: bestBlock.content, warnings: [], fromBlock: true };
    }
  }

  return { source: normalizedText, warnings: [], fromBlock: false };
}

export function parseProtocolReply(input: ParseInput, expectedNonce: string): ParseResult {
  const { source, warnings: fenceWarnings, fromBlock } = selectSourceText(input, expectedNonce);
  const warnings = [...fenceWarnings];
  const errors: string[] = [];
  const actions: SaddleAction[] = [];

  if (!source.trim()) {
    return {
      actions: [],
      errors: ['Empty model reply.'],
      warnings,
      truncated: false,
      hasProtocolBlock: false,
      usedNonce: null,
    };
  }

  let lines = source.split('\n');
  const detected = detectActiveNonce(lines, expectedNonce);
  let activeNonce = detected.activeNonce;
  if (detected.warning) {
    warnings.push(detected.warning);
  }

  if (!activeNonce && fromBlock) {
    const hasNoncelessKnown = lines.some((rawLine) => {
      const m = cleanDirectiveLine(rawLine).match(NONCELESS_DIRECTIVE_RE);
      return Boolean(m && KNOWN_VERBS.has(m[1]!.toLowerCase()));
    });
    if (hasNoncelessKnown) {
      activeNonce = expectedNonce.toLowerCase();
      warnings.push('Model omitted nonce inside saddle fence; recovered directives.');
      lines = lines.map((rawLine) => {
        const m = cleanDirectiveLine(rawLine).match(NONCELESS_DIRECTIVE_RE);
        if (m && KNOWN_VERBS.has(m[1]!.toLowerCase())) {
          return `@@${activeNonce} ${m[1]!}${m[2] ? ` ${m[2]}` : ''}`;
        }
        return rawLine;
      });
    }
  }

  if (!activeNonce) {
    if (
      fromBlock &&
      !/@@[ \t]*000000\b/.test(source) &&
      !/^[ \t]*@@/m.test(source) &&
      source.trim().length > 0
    ) {
      warnings.push('Recovered prose-only saddle fence as say action.');
      return {
        actions: [{ type: 'say', text: source.trim() }],
        errors: [],
        warnings,
        truncated: false,
        hasProtocolBlock: true,
        usedNonce: expectedNonce.toLowerCase(),
      };
    }
    return {
      actions: [],
      errors: ['No valid Saddle directive lines found.'],
      warnings,
      truncated: false,
      hasProtocolBlock: fromBlock,
      usedNonce: null,
    };
  }

  if (!fromBlock) {
    warnings.push('No saddle fence found; parsed directives from message body.');
  }

  const parseTodoItems = (rawLines: string[]): TodoItem[] => {
    const joined = rawLines.join('\n').trim();
    if (!joined) return [];
    if (joined.startsWith('[')) {
      try {
        const parsed = JSON.parse(joined) as unknown;
        if (Array.isArray(parsed)) {
          const out: TodoItem[] = [];
          for (const entry of parsed) {
            if (!entry || typeof entry !== 'object') continue;
            const rec = entry as Record<string, unknown>;
            const content = typeof rec.content === 'string' ? rec.content.trim() : '';
            if (!content) continue;
            const rawStatus = typeof rec.status === 'string' ? rec.status.toLowerCase() : 'pending';
            const status: TodoStatus =
              rawStatus === 'completed' || rawStatus === 'done'
                ? 'completed'
                : rawStatus === 'in_progress' || rawStatus === 'active'
                  ? 'in_progress'
                  : 'pending';
            out.push({ content, status });
          }
          if (out.length > 0) return out;
        }
      } catch {
        // Fall through to checklist line parsing.
      }
    }

    const items: TodoItem[] = [];
    for (const line of rawLines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const m = trimmed.match(/^[-*]?\s*\[([^\]]*)\]\s*(.+)$/);
      if (m) {
        const tag = m[1]!.trim().toLowerCase();
        const content = m[2]!.trim();
        if (!content) continue;
        let status: TodoStatus = 'pending';
        if (tag === 'completed' || tag === 'x' || tag === 'done') {
          status = 'completed';
        } else if (tag === 'in_progress' || tag === 'in-progress' || tag === '>' || tag === '~') {
          status = 'in_progress';
        }
        items.push({ content, status });
      } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
        const content = trimmed.slice(2).trim();
        if (content) items.push({ content, status: 'pending' });
      }
    }
    return items;
  };

  type BuilderState =
    | { kind: 'none' }
    | { kind: 'say'; lines: string[] }
    | { kind: 'write'; path: string; lines: string[] }
    | { kind: 'run'; lines: string[] }
    | { kind: 'todowrite'; lines: string[] }
    | {
        kind: 'edit';
        path: string;
        replaceAll?: boolean;
        edits: EditPair[];
        phase: 'await_find' | 'in_find' | 'await_replace' | 'in_replace';
        findLines: string[];
        replaceLines: string[];
      };

  let state: BuilderState = { kind: 'none' };
  let sawEnd = false;
  let sawAnyDirective = false;

  const flushState = (): void => {
    if (state.kind === 'say') {
      actions.push({ type: 'say', text: state.lines.join('\n').trim() });
    } else if (state.kind === 'write') {
      actions.push({ type: 'write', path: state.path, content: state.lines.join('\n') });
    } else if (state.kind === 'run') {
      const cmd = state.lines.join('\n').trim();
      if (!cmd) {
        errors.push("Directive 'run' requires cmd=<command> or command body.");
      } else {
        actions.push({ type: 'run', cmd });
      }
    } else if (state.kind === 'todowrite') {
      const items = parseTodoItems(state.lines);
      actions.push({ type: 'todowrite', items });
    } else if (state.kind === 'edit') {
      if (state.phase === 'in_replace') {
        state.edits.push({
          find: state.findLines.join('\n'),
          replace: state.replaceLines.join('\n'),
        });
      } else if (state.phase === 'in_find' || state.phase === 'await_replace') {
        errors.push(`Incomplete find/replace pair in edit for path=${state.path}.`);
      }

      if (state.edits.length === 0) {
        errors.push(`Edit directive for path=${state.path} has no complete find/replace pairs.`);
      } else {
        actions.push({
          type: 'edit',
          path: state.path,
          edits: state.edits,
          replaceAll: state.replaceAll,
        });
      }
    }
    state = { kind: 'none' };
  };

  for (const rawLine of lines) {
    const cleaned = cleanDirectiveLine(rawLine);
    const match = cleaned.match(DIRECTIVE_RE);

    if (match && match[1]!.toLowerCase() === activeNonce) {
      const verb = (match[2] ?? '').toLowerCase();
      const args = match[3];
      sawAnyDirective = true;

      if (sawEnd) {
        warnings.push(`Ignored directive @@${activeNonce} ${verb} after end.`);
        continue;
      }

      if (verb === 'find' || verb === 'replace') {
        if (state.kind !== 'edit') {
          errors.push(`Directive '${verb}' appeared outside of an 'edit' block.`);
          continue;
        }
        if (verb === 'find') {
          if (state.phase === 'in_replace') {
            state.edits.push({
              find: state.findLines.join('\n'),
              replace: state.replaceLines.join('\n'),
            });
            state.findLines = [];
            state.replaceLines = [];
            state.phase = 'in_find';
          } else if (state.phase === 'await_find') {
            state.phase = 'in_find';
          } else {
            errors.push(`Duplicate 'find' directive in edit for path=${state.path}.`);
          }
          continue;
        }
        // verb === 'replace'
        if (state.phase === 'in_find') {
          state.phase = 'in_replace';
        } else {
          errors.push(`Unexpected 'replace' directive in edit for path=${state.path}.`);
        }
        continue;
      }

      flushState();

      if (verb === 'end') {
        sawEnd = true;
        break;
      }

      if (verb === 'say') {
        state = { kind: 'say', lines: [] };
        continue;
      }

      if (verb === 'write') {
        const filePath = parsePathArg(args);
        if (!filePath) {
          errors.push("Directive 'write' requires path=<relative-path>.");
          continue;
        }
        state = { kind: 'write', path: filePath, lines: [] };
        continue;
      }

      if (verb === 'edit') {
        const kv = parseKvArgs(args);
        const filePath = kv.path && kv.path.length > 0 ? kv.path : null;
        if (!filePath) {
          errors.push("Directive 'edit' requires path=<relative-path>.");
          continue;
        }
        const replaceAll = kv.replaceAll === 'true' || kv.replace_all === 'true';
        state = {
          kind: 'edit',
          path: filePath,
          replaceAll: replaceAll || undefined,
          edits: [],
          phase: 'await_find',
          findLines: [],
          replaceLines: [],
        };
        continue;
      }

      if (verb === 'delete') {
        const filePath = parsePathArg(args);
        if (!filePath) {
          errors.push("Directive 'delete' requires path=<relative-path>.");
          continue;
        }
        actions.push({ type: 'delete', path: filePath });
        continue;
      }

      if (verb === 'move') {
        const kv = parseKvArgs(args);
        const from = kv.from || kv.path || kv.src;
        const to = kv.to || kv.dest;
        if (!from || !to) {
          errors.push("Directive 'move' requires from=<path> to=<path>.");
          continue;
        }
        actions.push({ type: 'move', from, to });
        continue;
      }

      if (verb === 'mkdir') {
        const dirPath = parsePathArg(args);
        if (!dirPath) {
          errors.push("Directive 'mkdir' requires path=<relative-dir>.");
          continue;
        }
        actions.push({ type: 'mkdir', path: dirPath });
        continue;
      }

      if (verb === 'read') {
        const kv = parseKvArgs(args);
        const filePath = kv.path;
        if (!filePath) {
          errors.push("Directive 'read' requires path=<relative-path>.");
          continue;
        }
        const start = parsePositiveInt(kv.start);
        const end = parsePositiveInt(kv.end);
        actions.push({ type: 'read', path: filePath, start, end });
        continue;
      }

      if (verb === 'list') {
        const dirPath = parsePathArg(args) ?? '.';
        actions.push({ type: 'list', path: dirPath });
        continue;
      }

      if (verb === 'glob') {
        const kv = parseKvArgs(args);
        const pattern = kv.pattern || kv.path;
        if (!pattern) {
          errors.push("Directive 'glob' requires pattern=<glob>.");
          continue;
        }
        actions.push({ type: 'glob', pattern });
        continue;
      }

      if (verb === 'grep') {
        const kv = parseKvArgs(args);
        const pattern = kv.pattern || kv.query;
        if (!pattern) {
          errors.push("Directive 'grep' requires pattern=<text-or-regex>.");
          continue;
        }
        const caseInsensitive = kv.case === 'i' || kv.ignoreCase === 'true';
        actions.push({
          type: 'grep',
          pattern,
          path: kv.path || undefined,
          caseInsensitive,
        });
        continue;
      }

      if (verb === 'check') {
        const target = parsePathArg(args) ?? '.';
        actions.push({ type: 'check', path: target });
        continue;
      }

      if (verb === 'todowrite') {
        state = { kind: 'todowrite', lines: [] };
        continue;
      }

      if (verb === 'run') {
        const kv = parseKvArgs(args);
        const inlineCmd = kv.cmd || (args && !args.includes('=') ? args.trim() : '');
        if (inlineCmd) {
          actions.push({ type: 'run', cmd: inlineCmd });
        } else {
          state = { kind: 'run', lines: [] };
        }
        continue;
      }

      if (verb === 'done') {
        actions.push({ type: 'done' });
        continue;
      }

      errors.push(`Unknown directive verb: ${verb || '(empty)'}`);
      continue;
    }

    if (sawEnd) continue;

    if (
      state.kind === 'say' ||
      state.kind === 'write' ||
      state.kind === 'run' ||
      state.kind === 'todowrite'
    ) {
      state.lines.push(rawLine);
    } else if (state.kind === 'edit') {
      if (state.phase === 'in_find') {
        state.findLines.push(rawLine);
      } else if (state.phase === 'in_replace') {
        state.replaceLines.push(rawLine);
      } else if (rawLine.trim().length > 0) {
        errors.push(`Unexpected text inside edit block before find/replace: ${rawLine.slice(0, 60)}`);
      }
    }
  }

  flushState();

  const truncated = sawAnyDirective && !sawEnd;
  if (truncated) {
    warnings.push(`Missing @@${activeNonce} end directive; reply treated as truncated.`);
  }

  return {
    actions,
    errors,
    warnings,
    truncated,
    hasProtocolBlock: true,
    usedNonce: activeNonce,
  };
}

export interface LiveStreamAction {
  verb: string;
  target?: string;
  active: boolean;
}

export interface LiveStreamPreview {
  sayText: string;
  actions: LiveStreamAction[];
  activeVerb?: string;
  activeTarget?: string;
  charCount: number;
}

const RAW_CODE_LINE_RE =
  /^\s*(?:<!doctype\b|<\/?(?:html|head|body|meta|link|script|style|div|section|header|footer|nav|main|svg)\b|@@|```|import\s+|export\s+(?:default|const|function|class|interface|type)\b|const\s+\w+\s*=|function\s+\w+\s*\(|\/\*|\*\s|body\s*\{|:root\s*\{)/i;

export function extractLiveStreamPreview(rawText: string): LiveStreamPreview {
  const charCount = rawText.length;
  if (!rawText.trim()) {
    return { sayText: '', actions: [], charCount: 0 };
  }

  const normalized = normalizeLineEndings(rawText);
  const lines = normalized.split('\n');
  const sayParts: string[] = [];
  const actions: LiveStreamAction[] = [];
  let currentSay: string[] = [];
  let mode: 'preamble' | 'say' | 'other' = 'preamble';
  let sawProtocolSignal = false;
  let activeVerb: string | undefined;
  let activeTarget: string | undefined;
  const preambleLines: string[] = [];

  for (const rawLine of lines) {
    const cleaned = cleanDirectiveLine(rawLine);
    const trimmed = cleaned.trim();

    if (/^`{3,}\s*saddle\b/i.test(trimmed) || /^`{5,}$/.test(trimmed)) {
      sawProtocolSignal = true;
      continue;
    }
    if (!sawProtocolSignal && /^(saddle|copy code|kodu kopyala)$/i.test(trimmed)) {
      sawProtocolSignal = true;
      continue;
    }

    // Half-typed directive line (e.g. "@@a1b2" before verb arrives) — never show in chat
    if (/^[ \t]*@@[0-9a-fA-F]{0,12}:?[ \t]*$/.test(cleaned)) {
      sawProtocolSignal = true;
      continue;
    }

    const dirMatch = cleaned.match(DIRECTIVE_RE);
    const noncelessMatch = !dirMatch ? cleaned.match(NONCELESS_DIRECTIVE_RE) : null;
    const verb = dirMatch
      ? (dirMatch[2] ?? '').toLowerCase()
      : noncelessMatch
        ? noncelessMatch[1]!.toLowerCase()
        : '';
    const args = dirMatch ? dirMatch[3] : noncelessMatch?.[2];
    const isDummyNonce = Boolean(dirMatch && dirMatch[1]!.toLowerCase() === EXAMPLE_NONCE);

    if (!isDummyNonce && KNOWN_VERBS.has(verb)) {
      sawProtocolSignal = true;
      if (mode === 'say' && currentSay.length > 0) {
        sayParts.push(currentSay.join('\n').trim());
        currentSay = [];
      }
      for (const a of actions) a.active = false;

      if (verb === 'say') {
        mode = 'say';
        activeVerb = undefined;
        activeTarget = undefined;
      } else if (verb === 'end' || verb === 'done') {
        mode = 'other';
        activeVerb = undefined;
        activeTarget = undefined;
      } else if (verb === 'find' || verb === 'replace') {
        mode = 'other';
      } else {
        mode = 'other';
        activeVerb = verb;
        const kv = parseKvArgs(args);
        activeTarget = kv.path ?? kv.to ?? kv.pattern ?? kv.cmd;
        actions.push({ verb, target: activeTarget, active: true });
      }
      continue;
    }

    if (mode === 'say') {
      currentSay.push(rawLine);
    } else if (mode === 'preamble' && !sawProtocolSignal) {
      if (RAW_CODE_LINE_RE.test(trimmed)) {
        sawProtocolSignal = true;
        continue;
      }
      preambleLines.push(rawLine);
    }
  }

  if (mode === 'say' && currentSay.length > 0) {
    sayParts.push(currentSay.join('\n').trim());
  }

  const sayText = sawProtocolSignal
    ? sayParts.filter(Boolean).join('\n\n')
    : preambleLines.join('\n').trim();

  return { sayText, actions, activeVerb, activeTarget, charCount };
}
