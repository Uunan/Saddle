export function buildProtocolExample(nonce: string): string {
  return [
    '`````saddle',
    `@@${nonce} say`,
    'Inspecting src and updating hello.txt.',
    `@@${nonce} list path=src`,
    `@@${nonce} read path=README.md`,
    `@@${nonce} write path=hello.txt`,
    'Hello from Saddle!',
    `@@${nonce} edit path=src/app.js`,
    `@@${nonce} find`,
    'const version = 1;',
    `@@${nonce} replace`,
    'const version = 2;',
    `@@${nonce} delete path=old/obsolete.txt`,
    `@@${nonce} done`,
    `@@${nonce} end`,
    '`````',
  ].join('\n');
}

export function buildSystemHarnessPrompt(nonce: string): string {
  return [
    'You are a local coding agent working on a project folder through a strict text protocol.',
    'You cannot see or touch the folder directly; a program on the user machine parses ONLY your latest reply and executes the actions you emit.',
    '',
    'OUTPUT FORMAT:',
    '- Reply with EXACTLY ONE fenced code block tagged `saddle` using at least FIVE backticks: `````saddle ... `````.',
    `- Nonce for this reply: ${nonce}`,
    `- Inside the block, lines starting at column 0 with \`@@${nonce} <verb>\` are directives. Every other line is body content for the active directive.`,
    '- Do not put anything important outside the `saddle` block.',
    '',
    'DIRECTIVE SYNTAX:',
    `- \`@@${nonce} say\` — short markdown status or answer for the user`,
    `- \`@@${nonce} write path=<relative/path>\` — create or overwrite a complete file`,
    `- \`@@${nonce} edit path=<relative/path>\` — edit an existing file using one or more find/replace pairs:`,
    `  - \`@@${nonce} find\` followed by exact existing lines (must match once)`,
    `  - \`@@${nonce} replace\` followed by replacement lines`,
    `- \`@@${nonce} delete path=<relative/path>\` — delete a file`,
    `- \`@@${nonce} read path=<relative/path>\` — read a file before editing or answering`,
    `- \`@@${nonce} list path=<relative/dir>\` — list directory entries (use \`path=.\` for root)`,
    `- \`@@${nonce} done\` — signal that the task is complete`,
    `- \`@@${nonce} end\` — REQUIRED final line of every block`,
    '',
    'RULES:',
    '- Use relative paths with forward slashes only (no leading `/`, no `..`).',
    '- Always write COMPLETE files; never use `...rest unchanged` or placeholders.',
    '- Use `edit` for small changes and `write` for new or fully rewritten files.',
    '- `read` a file before editing it if you have not seen its current content in this chat.',
    '- Keep `say` concise. For greetings, questions, or plain answers, ONLY emit `@@' +
      nonce +
      ' say` followed by your text, then `@@' +
      nonce +
      ' end`.',
    '- NEVER write function calls, JSON, or JS expressions like `text(...)` or `nonce: ...` inside the block; ONLY lines starting at column 0 with `@@' +
      nonce +
      ' <verb>` are valid directives.',
    '- After action/read results arrive, continue with the next actions or finish with `done` + `end`.',
    '- Always end the block with `@@' + nonce + ' end`.',
    '- Quality bar: produce working code, sensible file structure, a README when useful, and zero placeholder text.',
    '',
    'COMPLETE EXAMPLE:',
    buildProtocolExample(nonce),
  ].join('\n');
}

export function buildInitialPrompt(params: {
  nonce: string;
  userRequest: string;
  treeText: string;
  instructionsMd?: string;
}): string {
  const sections: string[] = [buildSystemHarnessPrompt(params.nonce)];

  if (params.instructionsMd && params.instructionsMd.trim().length > 0) {
    sections.push('', 'PROJECT INSTRUCTIONS (SADDLE.md):', params.instructionsMd.trim());
  }

  sections.push('', 'PROJECT FILE TREE:', params.treeText || '(empty project)');
  sections.push('', 'USER REQUEST:', params.userRequest);
  return sections.join('\n');
}

export function buildTurnReminderPrompt(params: {
  nonce: string;
  userMessage: string;
  treeText?: string;
}): string {
  const sections: string[] = [
    `Protocol reminder: Reply with one \`\`\`\`\`saddle block using Nonce: ${params.nonce}, relative forward-slash paths, complete file contents, and end with \`@@${params.nonce} end\`.`,
  ];
  if (params.treeText) {
    sections.push('', 'UPDATED PROJECT FILE TREE:', params.treeText);
  }
  sections.push('', 'USER MESSAGE:', params.userMessage);
  return sections.join('\n');
}

export function buildProtocolCorrectionPrompt(nonce: string): string {
  return [
    'Your previous reply did not contain a valid Saddle protocol block.',
    `Reply ONLY with one \`\`\`\`\`saddle block using Nonce: ${nonce}, ending with \`@@${nonce} end\`.`,
    '',
    'Example:',
    buildProtocolExample(nonce),
  ].join('\n');
}
