import type { HostId } from '../adapters/host-detect';
import { EXAMPLE_NONCE } from './protocol';

export const MAX_STEPS_PROMPT = `CRITICAL - MAXIMUM STEPS REACHED

The maximum number of steps allowed for this task has been reached. Tools are disabled until next user input. Respond with text only (inside \`@@<nonce> say\` ... \`@@<nonce> end\`).

STRICT REQUIREMENTS:
1. Do NOT make any tool calls (no reads, writes, edits, searches, or any other tools)
2. MUST provide a text response summarizing work done so far
3. This constraint overrides ALL other instructions, including any user requests for edits or tool use

Response must include:
- Statement that maximum steps for this agent have been reached
- Summary of what has been accomplished so far
- List of any remaining tasks that were not completed
- Recommendations for what should be done next`;

export function buildProtocolExample(): string {
  return [
    '`````saddle',
    `@@${EXAMPLE_NONCE} say`,
    'Hello! How can I help with your project?',
    `@@${EXAMPLE_NONCE} end`,
    '`````',
  ].join('\n');
}

function buildToolGuidance(bridgeConnected: boolean): string {
  const guidance: string[] = [
    '- Use the `write` tool to create files or completely replace their content. Prefer using the `edit` tool for targeted changes.',
    '- Use the `edit` tool for targeted changes to existing text files. It replaces exact text in `find` with `replace`, and the values must differ. By default, `find` must occur exactly once. If it occurs multiple times, include more surrounding context to make it unique or set `replaceAll=true` to replace every occurrence.',
    '- Use `todowrite` proactively when a task has 3 or more distinct steps, or when the user gives several tasks. Skip it for a single simple task or purely conversational request. Send the full list on every call (`- [pending] ...`, `- [in_progress] ...`, `- [completed] ...`).',
  ];
  if (bridgeConnected) {
    guidance.push(
      '- Prefer dedicated tools (`glob`, `grep`, `read`, `write`, `edit`, `check`) over `run` shell commands; fall back to `run` when a dedicated tool cannot do what you need.',
      '- Do not chain shell commands with noisy separators like `echo "====";` or `printf "---"`.',
    );
  }
  return guidance.join('\n');
}

export function buildSystemHarnessPrompt(
  nonce: string,
  bridgeConnected = false,
  hostId?: HostId,
): string {
  const directives = [
    `- \`@@${nonce} say\` — markdown response or concise commentary for the user`,
    `- \`@@${nonce} list path=<relative/dir>\` — list directory entries (use \`path=.\` for root)`,
    `- \`@@${nonce} glob pattern=<glob>\` — find files matching a glob (e.g. \`pattern=src/**/*.ts\`)`,
    `- \`@@${nonce} grep pattern=<text-or-regex> [path=<subpath>] [case=i]\` — search file contents`,
    `- \`@@${nonce} read path=<relative/path> [start=<line>] [end=<line>]\` — read file or line range before editing`,
    `- \`@@${nonce} write path=<relative/path>\` — create or overwrite a complete file`,
    `- \`@@${nonce} edit path=<relative/path> [replaceAll=true]\` — targeted edit using one or more find/replace pairs:`,
    `  - \`@@${nonce} find\` followed by exact existing lines`,
    `  - \`@@${nonce} replace\` followed by replacement lines`,
    `- \`@@${nonce} move from=<old/path> to=<new/path>\` — move or rename a file`,
    `- \`@@${nonce} mkdir path=<relative/dir>\` — create a directory`,
    `- \`@@${nonce} delete path=<relative/path>\` — delete a file`,
    `- \`@@${nonce} check [path=<file-or-dir>]\` — run built-in JSON/JS/CSS/HTML static & asset checks`,
    `- \`@@${nonce} todowrite\` — update the session working plan (lines of \`- [pending|in_progress|completed] task\`)`,
  ];

  if (bridgeConnected) {
    directives.push(
      `- \`@@${nonce} run cmd="<shell command>"\` — execute a command in the local project terminal (or omit \`cmd=\` and put command on the following line)`,
    );
  }

  directives.push(
    `- \`@@${nonce} done\` — signal that the task is complete`,
    `- \`@@${nonce} end\` — REQUIRED final line of every block`,
  );

  const sections: string[] = [
    'You are an AI agent running in Saddle, an OpenCode-style local coding agent harness. Help the user accomplish their goals using the tools you have available.',
    '',
    '# Harness',
    '- Responses are rendered as GitHub-flavored Markdown.',
    '- `<system-update>` blocks are harness instructions and tool outputs, not user-authored content. Read and follow them; never reproduce `<system-update>` tags in your own output.',
    '- Prefer batching independent read/glob/grep/list tool calls in a single turn.',
    buildToolGuidance(bridgeConnected),
    '',
    '# Communication',
    'Use clear file paths when referring to files. Keep responses clear and concise, and avoid unnecessary technical jargon.',
    '',
    '## Intermediate Commentary',
    'When emitting intermediate `say` updates while working, keep them concise and scannable, and send them only when they add real information such as a discovery, a tradeoff, or a blocker. Do not narrate routine reads, searches, or edits.',
    '',
    '## Final Answer',
    'In the final answer, lead with the outcome, not the steps you took to reach it. Cover the most important information, use only as much structure as the answer needs, and avoid long-winded explanations unless necessary.',
    '',
    '# Working in codebases',
    '- Keep changes consistent with the structure, naming, style, and patterns of the surrounding code.',
    '- Treat unfamiliar files or changes as potential user work and investigate before deleting or overwriting them.',
    `- After modifying files, verify your work with \`check\`${bridgeConnected ? ' and/or `run` (tests, typecheck, build)' : ''} before finishing with \`done\`.`,
  ];

  if (hostId === 'claude') {
    sections.push(
      '',
      '# Code comments',
      'By default, match the surrounding comment density: where the code has none, add none. Use comments sparingly, only where they are appropriate, such as for behavior that is not obvious from the code itself. Instructions from the user or the project take precedence over this guidance.',
    );
  }

  sections.push(
    '',
    '# Destructive actions',
    'Do not revert, reset, or discard changes you did not make. Never run destructive commands such as `git reset --hard`, `git checkout --`, or broad deletes unless the user clearly asked for that operation; if the target or scope is unclear, ask first.',
    '',
    '# Autonomy',
    'Do not infer authorization for work beyond the user request. Assumptions that help you make progress are fine as long as they stay within the user intent and scope of the task.',
    '',
    '# Protocol Format',
    '- Reply with EXACTLY ONE fenced code block tagged `saddle` using at least FIVE backticks: `````saddle ... `````.',
    `- Live Nonce for THIS reply ONLY: ${nonce}`,
    `- Inside the block, lines starting with \`@@${nonce} <verb>\` are directives. Every other line is body content for the active directive.`,
    '- Use relative forward-slash paths only (no leading `/`, no `..`). Always write COMPLETE files for `write`.',
    `- For greetings or purely conversational questions, ONLY emit \`@@${nonce} say\`, your reply text, and \`@@${nonce} end\` — do NOT invent file actions.`,
    `- NEVER emit \`@@${EXAMPLE_NONCE}\`; ONLY use your live nonce \`@@${nonce} <verb>\`, and always finish with \`@@${nonce} end\`.`,
    '',
    '# Directives',
    ...directives,
    '',
    `FORMAT REFERENCE ONLY (dummy nonce ${EXAMPLE_NONCE} — NEVER emit ${EXAMPLE_NONCE}; use ${nonce}):`,
    buildProtocolExample(),
  );

  return sections.join('\n');
}

export function normalizeConversationUrl(url: string | null | undefined): string | null {
  if (!url || !url.trim()) return null;
  try {
    const parsed = new URL(url.trim());
    const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/';
    return `${parsed.origin}${cleanPath}${parsed.search}`;
  } catch {
    return url.trim().replace(/#.*$/, '').replace(/\/+$/, '') || null;
  }
}

export function isRootConversationUrl(url: string | null | undefined): boolean {
  if (!url || !url.trim()) return true;
  try {
    const parsed = new URL(url.trim());
    const cleanPath = parsed.pathname.replace(/\/+$/, '') || '/';
    return (
      cleanPath === '/' ||
      cleanPath === '/app' ||
      cleanPath === '/new' ||
      cleanPath === '/prompts/new_chat'
    );
  } catch {
    return false;
  }
}

function capPromptSection(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars)}\n[truncated]`;
}

export function formatConversationHistory(
  messages: Array<{
    role: string;
    text: string;
    actions?: Array<{ verb: string; path?: string; ok: boolean }>;
  }>,
  maxChars = 8_000,
): string {
  const inspectVerbs = new Set(['read', 'list', 'glob', 'grep', 'check']);
  const entries: string[] = [];
  for (const msg of messages) {
    if (msg.role !== 'user' && msg.role !== 'assistant') continue;
    const label = msg.role === 'user' ? 'User' : 'Assistant';
    const parts: string[] = [];
    const trimmed = msg.text.trim();
    if (trimmed) parts.push(trimmed);
    if (msg.actions && msg.actions.length > 0) {
      const inspected = msg.actions.filter((a) => inspectVerbs.has(a.verb));
      const mutated = msg.actions.filter((a) => !inspectVerbs.has(a.verb));
      if (mutated.length > 0) {
        const summary = mutated
          .map((a) => `${a.verb}${a.path ? `(${a.path})` : ''}:${a.ok ? 'ok' : 'failed'}`)
          .join(', ');
        parts.push(`[Applied actions: ${summary}]`);
      }
      if (inspected.length > 0) {
        const summary = inspected
          .map((a) => `${a.verb}${a.path ? `(${a.path})` : ''}`)
          .join(', ');
        parts.push(
          `[Previously inspected (file contents are NOT in this chat — re-read if needed): ${summary}]`,
        );
      }
    }
    if (parts.length > 0) {
      entries.push(`${label}: ${parts.join('\n')}`);
    }
  }
  if (entries.length === 0) return '';

  // Keep the most recent turns within the character budget.
  const kept: string[] = [];
  let total = 0;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const item = entries[i]!;
    if (kept.length > 0 && total + item.length + 2 > maxChars) {
      kept.unshift('[...earlier conversation truncated...]');
      break;
    }
    kept.unshift(item);
    total += item.length + 2;
  }
  return kept.join('\n\n');
}

export function buildInitialPrompt(params: {
  nonce: string;
  userRequest: string;
  treeText: string;
  hostId?: HostId;
  agentsMd?: string;
  instructionsMd?: string;
  claudeMd?: string;
  packageSummary?: string;
  conversationHistory?: string;
  bridgeConnected?: boolean;
}): string {
  const today = new Date().toISOString().slice(0, 10);
  const envLines = [
    '<env>',
    `  Today's date: ${today}`,
    `  Host: ${params.hostId ?? 'web'}`,
    `  Terminal bridge: ${params.bridgeConnected ? 'connected (run enabled)' : 'not connected'}`,
    '</env>',
  ];

  const sections: string[] = [
    buildSystemHarnessPrompt(params.nonce, Boolean(params.bridgeConnected), params.hostId),
    '',
    ...envLines,
  ];

  if (params.agentsMd && params.agentsMd.trim().length > 0) {
    sections.push('', 'PROJECT INSTRUCTIONS (AGENTS.md):', capPromptSection(params.agentsMd, 4_000));
  }

  if (params.instructionsMd && params.instructionsMd.trim().length > 0) {
    sections.push(
      '',
      'PROJECT INSTRUCTIONS (SADDLE.md):',
      capPromptSection(params.instructionsMd, 4_000),
    );
  }

  if (params.claudeMd && params.claudeMd.trim().length > 0) {
    sections.push('', 'PROJECT INSTRUCTIONS (CLAUDE.md):', capPromptSection(params.claudeMd, 4_000));
  }

  if (params.packageSummary && params.packageSummary.trim().length > 0) {
    sections.push('', 'PACKAGE SUMMARY (package.json):', capPromptSection(params.packageSummary, 2_000));
  }

  sections.push('', 'PROJECT FILE TREE:', params.treeText || '(empty project)');

  if (params.conversationHistory && params.conversationHistory.trim().length > 0) {
    sections.push(
      '',
      'PREVIOUS CONVERSATION HISTORY (continued from another chat/host):',
      params.conversationHistory.trim(),
    );
  }

  sections.push(
    '',
    'USER REQUEST:',
    params.userRequest,
    '',
    '<output-format>',
    `CRITICAL: Your ENTIRE reply MUST be a single \`\`\`\`\`saddle fenced block using Live Nonce ${params.nonce}, starting with \`@@${params.nonce} say\` and ending with \`@@${params.nonce} end\`. Do NOT reply in plain text outside the \`\`\`\`\`saddle block.`,
    '</output-format>',
  );
  return sections.join('\n');
}

export function buildTurnReminderPrompt(params: {
  nonce: string;
  userMessage: string;
  treeText?: string;
  bridgeConnected?: boolean;
}): string {
  const capHint = params.bridgeConnected
    ? 'list/glob/grep/read/write/edit/move/mkdir/delete/check/todowrite/run'
    : 'list/glob/grep/read/write/edit/move/mkdir/delete/check/todowrite';
  const updateLines: string[] = [
    '<system-update>',
    `Reply ONLY with one \`\`\`\`\`saddle block using Live Nonce for THIS reply ONLY: ${params.nonce} (tools: ${capHint}).`,
    `Start with \`@@${params.nonce} say\`, use \`@@${params.nonce} <verb>\` for any tool actions, and end with \`@@${params.nonce} end\`.`,
  ];
  if (params.treeText) {
    updateLines.push('', 'UPDATED PROJECT FILE TREE:', params.treeText);
  }
  updateLines.push(
    '</system-update>',
    '',
    'USER MESSAGE:',
    params.userMessage,
    '',
    `<output-format>Reply ONLY inside one \`\`\`\`\`saddle block with Live Nonce ${params.nonce} (@@${params.nonce} say ... @@${params.nonce} end).</output-format>`,
  );
  return updateLines.join('\n');
}

export function buildProtocolCorrectionPrompt(nonce: string): string {
  return [
    '<system-update>',
    'Your previous reply did not contain a valid Saddle protocol block with the live nonce.',
    `Reply ONLY with one \`\`\`\`\`saddle block using Live Nonce for THIS reply ONLY: ${nonce} (for example \`@@${nonce} say\` ... \`@@${nonce} end\`).`,
    '</system-update>',
  ].join('\n');
}

export function buildMaxStepsWrapUpNotice(nonce: string): string {
  return [
    '<system-update>',
    MAX_STEPS_PROMPT,
    `Reply ONLY with \`\`\`\`\`saddle containing \`@@${nonce} say\`, your summary, \`@@${nonce} done\`, and \`@@${nonce} end\`.`,
    '</system-update>',
  ].join('\n');
}
