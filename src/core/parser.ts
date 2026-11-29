import type { EditPair, SaddleAction } from './protocol';

export interface ParseResult {
  actions: SaddleAction[];
  errors: string[];
  warnings: string[];
  truncated: boolean;
  hasProtocolBlock: boolean;
  usedNonce: string | null;
}

export type ParseInput = string | { text: string; codeBlocks?: string[] };

const DIRECTIVE_RE = /^@@([0-9a-fA-F]{6})(?:[ \t]+([a-zA-Z_-]+)(?:[ \t]+(.*))?)?$/;
const KNOWN_VERBS = new Set(['say', 'write', 'edit', 'find', 'replace', 'delete', 'read', 'list', 'done', 'end']);

function normalizeLineEndings(input: string): string {
  return input.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function cleanDirectiveLine(line: string): string {
  return line.replace(/\u00a0/g, ' ').replace(/[ \t]+$/g, '');
}

function extractSaddleFence(text: string): { content: string; warnings: string[] } | null {
  const lines = text.split('\n');
  const warnings: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = cleanDirectiveLine(lines[i] ?? '').trimStart();
    const openMatch = line.match(/^(`{3,})\s*saddle\b/i);
    if (!openMatch) continue;

    const fenceLen = openMatch[1]!.length;
    if (fenceLen < 5) {
      warnings.push(`Expected at least 5 backticks for saddle fence, got ${fenceLen}.`);
    }

    const body: string[] = [];
    let closed = false;
    for (let j = i + 1; j < lines.length; j += 1) {
      const candidate = cleanDirectiveLine(lines[j] ?? '').trim();
      const closeMatch = candidate.match(/^(`{3,})$/);
      if (closeMatch && closeMatch[1]!.length >= fenceLen) {
        closed = true;
        break;
      }
      body.push(lines[j] ?? '');
    }

    if (!closed) {
      warnings.push('Closing fence for saddle block is missing.');
    }

    return { content: body.join('\n'), warnings };
  }

  return null;
}

function parsePathArg(argText: string | undefined): string | null {
  if (!argText) return null;
  const trimmed = argText.trim();
  const match = trimmed.match(/^path\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+))$/);
  if (!match) return null;
  const value = match[1] ?? match[2] ?? match[3] ?? '';
  return value.length > 0 ? value : null;
}

function selectSourceText(input: ParseInput): {
  source: string;
  warnings: string[];
  fromBlock: boolean;
} {
  if (typeof input === 'string') {
    const normalized = normalizeLineEndings(input);
    const fenced = extractSaddleFence(normalized);
    if (fenced) {
      return { source: fenced.content, warnings: fenced.warnings, fromBlock: true };
    }
    return { source: normalized, warnings: [], fromBlock: false };
  }

  const normalizedText = normalizeLineEndings(input.text);
  const fenced = extractSaddleFence(normalizedText);
  if (fenced) {
    return { source: fenced.content, warnings: fenced.warnings, fromBlock: true };
  }

  if (input.codeBlocks && input.codeBlocks.length > 0) {
    for (let i = input.codeBlocks.length - 1; i >= 0; i -= 1) {
      const block = normalizeLineEndings(input.codeBlocks[i] ?? '');
      if (/^@@[0-9a-fA-F]{6}[ \t]+/m.test(cleanDirectiveLine(block))) {
        return { source: block, warnings: [], fromBlock: true };
      }
    }
  }

  return { source: normalizedText, warnings: [], fromBlock: false };
}

function detectActiveNonce(lines: string[], expectedNonce: string): {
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

export function parseProtocolReply(input: ParseInput, expectedNonce: string): ParseResult {
  const { source, warnings: fenceWarnings, fromBlock } = selectSourceText(input);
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

  const lines = source.split('\n');
  const { activeNonce, warning: nonceWarning } = detectActiveNonce(lines, expectedNonce);
  if (nonceWarning) {
    warnings.push(nonceWarning);
  }

  if (!activeNonce) {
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

  type BuilderState =
    | { kind: 'none' }
    | { kind: 'say'; lines: string[] }
    | { kind: 'write'; path: string; lines: string[] }
    | {
        kind: 'edit';
        path: string;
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
        actions.push({ type: 'edit', path: state.path, edits: state.edits });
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
        const filePath = parsePathArg(args);
        if (!filePath) {
          errors.push("Directive 'edit' requires path=<relative-path>.");
          continue;
        }
        state = {
          kind: 'edit',
          path: filePath,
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

      if (verb === 'read') {
        const filePath = parsePathArg(args);
        if (!filePath) {
          errors.push("Directive 'read' requires path=<relative-path>.");
          continue;
        }
        actions.push({ type: 'read', path: filePath });
        continue;
      }

      if (verb === 'list') {
        const dirPath = parsePathArg(args) ?? '.';
        actions.push({ type: 'list', path: dirPath });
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

    if (state.kind === 'say' || state.kind === 'write') {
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
