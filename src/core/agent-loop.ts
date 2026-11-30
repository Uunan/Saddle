import type { BlockerType, HostAdapter } from '../adapters/types';
import type { ProjectFS } from '../fs/project-fs';
import type { ApprovalMode } from '../store/prefs';
import type { SessionActionCard } from '../store/projects';
import {
  applyActionBatch,
  diffStats,
  previewActionBatch,
  type ActionPreview,
  type HistoryBatch,
} from './actions';
import { parseProtocolReply } from './parser';
import {
  buildInitialPrompt,
  buildMaxStepsWrapUpNotice,
  buildProtocolCorrectionPrompt,
  buildTurnReminderPrompt,
} from './prompt';
import {
  formatFeedbackMessage,
  generateNonce,
  type RunResultPayload,
  type SaddleAction,
  type TodoItem,
} from './protocol';
import { summarizePackageJson } from './search';
import { buildProjectTreeSummary } from './tree';

export type AgentLoopState =
  | 'idle'
  | 'sending'
  | 'waiting'
  | 'parsing'
  | 'approval'
  | 'applying'
  | 'feedback'
  | 'done'
  | 'error';

export interface AgentLoopStepReport {
  step: number;
  maxSteps: number;
  state: AgentLoopState;
  sayText?: string;
  cards?: SessionActionCard[];
  historyBatch?: HistoryBatch | null;
  filesChanged?: boolean;
}

export interface AgentLoopResult {
  status: 'done' | 'error' | 'aborted' | 'protocol_failure' | 'blocker';
  stepsUsed: number;
  blocker?: BlockerType;
  error?: string;
  canRetryProtocol?: boolean;
  changedPaths: string[];
}

export interface AgentLoopCallbacks {
  onStateChange?: (state: AgentLoopState, step: number, maxSteps: number) => void;
  onProgress?: (detail: string) => void;
  onStepOutput?: (report: AgentLoopStepReport) => void;
  onTodoUpdate?: (items: TodoItem[]) => void;
  requestApproval?: (previews: ActionPreview[]) => Promise<Set<number> | null>;
}

export interface AgentLoopParams {
  adapter: HostAdapter;
  fs: ProjectFS;
  userRequest: string;
  isFirstTurn: boolean;
  approvalMode: ApprovalMode;
  maxSteps?: number;
  timeoutMs?: number;
  signal: AbortSignal;
  initialProtocolFailures?: number;
  isProtocolCorrection?: boolean;
  autoRecoverProtocol?: boolean;
  conversationHistory?: string;
  bridgeConnected?: boolean;
  runCommand?: (cmd: string) => Promise<RunResultPayload>;
  callbacks?: AgentLoopCallbacks;
}

const MAX_TRUNCATION_CONTINUES = 3;
const MAX_CONSECUTIVE_PROTOCOL_FAILURES = 2;

export function isApprovalRequiredAction(action: SaddleAction): boolean {
  return (
    action.type === 'write' ||
    action.type === 'edit' ||
    action.type === 'delete' ||
    action.type === 'move' ||
    action.type === 'run'
  );
}

function hasApprovalRequiredActions(actions: SaddleAction[]): boolean {
  return actions.some(isApprovalRequiredAction);
}

function buildDetailForAction(
  action: SaddleAction,
  batchOut: Awaited<ReturnType<typeof applyActionBatch>>,
  cursors: { list: number; glob: number; grep: number; check: number; run: number },
): string | undefined {
  if (action.type === 'list') {
    const res = batchOut.listResults[cursors.list++];
    return res ? res.entries.slice(0, 60).join('\n') || '(empty)' : undefined;
  }
  if (action.type === 'glob') {
    const res = batchOut.globResults[cursors.glob++];
    return res ? res.matches.slice(0, 80).join('\n') || '(no matches)' : undefined;
  }
  if (action.type === 'grep') {
    const res = batchOut.grepResults[cursors.grep++];
    return res ? res.matches.slice(0, 60).join('\n') || '(no matches)' : undefined;
  }
  if (action.type === 'check') {
    const res = batchOut.checkResults[cursors.check++];
    return res ? res.issues.join('\n') || 'no issues found' : undefined;
  }
  if (action.type === 'run') {
    const res = batchOut.runResults[cursors.run++];
    if (!res) return undefined;
    const parts: string[] = [];
    if (res.stdout.trim()) parts.push(res.stdout.trim());
    if (res.stderr.trim()) parts.push(`[stderr]\n${res.stderr.trim()}`);
    return (parts.join('\n\n') || '(no output)').slice(0, 6000);
  }
  return undefined;
}

function buildCardsFromBatch(
  previews: ActionPreview[],
  batchOut: Pick<
    Awaited<ReturnType<typeof applyActionBatch>>,
    'results' | 'listResults' | 'globResults' | 'grepResults' | 'checkResults' | 'runResults'
  >,
  allActions: SaddleAction[],
): SessionActionCard[] {
  const previewByIdx = new Map<number, ActionPreview>(previews.map((p) => [p.index, p]));
  const cards: SessionActionCard[] = [];
  let resultCursor = 0;
  const cursors = { list: 0, glob: 0, grep: 0, check: 0, run: 0 };

  for (let idx = 0; idx < allActions.length; idx += 1) {
    const action = allActions[idx]!;
    if (action.type === 'say' || action.type === 'done') continue;
    const res = batchOut.results[resultCursor++];
    if (!res) continue;
    const preview = previewByIdx.get(idx);
    const sizeBytes =
      action.type === 'write'
        ? new TextEncoder().encode(action.content).byteLength
        : preview?.newContent != null
          ? new TextEncoder().encode(preview.newContent).byteLength
          : undefined;
    const stats = preview && preview.diff.length > 0 ? diffStats(preview.diff) : undefined;
    const hasCheckOutput =
      action.type === 'check' && (res.ok || Boolean(res.reason?.endsWith('issue(s)')));
    const hasRunOutput =
      action.type === 'run' &&
      (Boolean(res.reason?.startsWith('exit ')) || res.reason === 'timed out');
    const shouldBuildDetail =
      (res.ok &&
        (action.type === 'list' || action.type === 'glob' || action.type === 'grep')) ||
      hasCheckOutput ||
      hasRunOutput;
    const detail = shouldBuildDetail
      ? buildDetailForAction(action, batchOut as Awaited<ReturnType<typeof applyActionBatch>>, cursors)
      : undefined;

    cards.push({
      verb: res.verb,
      path: res.path,
      sizeBytes,
      ok: res.ok,
      reason: res.reason,
      detail,
      diff: preview?.diff,
      diffStats: stats,
    });
  }

  return cards;
}

export async function runAgentLoop(params: AgentLoopParams): Promise<AgentLoopResult> {
  const {
    adapter,
    fs,
    userRequest,
    isFirstTurn,
    approvalMode,
    maxSteps = 12,
    timeoutMs = 600_000,
    signal,
    bridgeConnected = Boolean(params.runCommand),
    runCommand,
    callbacks,
  } = params;

  let step = 0;
  let consecutiveProtocolFailures = params.initialProtocolFailures ?? 0;
  let consecutiveTruncations = 0;
  let lastActionSignature: string | null = null;
  let filesChangedSinceLastTree = false;
  const changedPaths = new Set<string>();

  let currentNonce = generateNonce();
  let outgoingPrompt: string;

  if (params.isProtocolCorrection) {
    outgoingPrompt = buildProtocolCorrectionPrompt(currentNonce);
  } else if (isFirstTurn) {
    const agentsMd = (await fs.exists('AGENTS.md'))
      ? await fs.readText('AGENTS.md')
      : undefined;
    const instructionsMd = (await fs.exists('SADDLE.md'))
      ? await fs.readText('SADDLE.md')
      : undefined;
    const claudeMd = (await fs.exists('CLAUDE.md'))
      ? await fs.readText('CLAUDE.md')
      : undefined;
    const packageSummary = await summarizePackageJson(fs);
    const treeText = await buildProjectTreeSummary(fs);
    outgoingPrompt = buildInitialPrompt({
      nonce: currentNonce,
      hostId: adapter.id,
      agentsMd,
      instructionsMd,
      claudeMd,
      packageSummary,
      treeText,
      conversationHistory: params.conversationHistory,
      userRequest,
      bridgeConnected,
    });
  } else {
    const treeText = await buildProjectTreeSummary(fs);
    outgoingPrompt = buildTurnReminderPrompt({
      nonce: currentNonce,
      treeText,
      userMessage: userRequest,
      bridgeConnected,
    });
  }

  const setState = (state: AgentLoopState): void => {
    callbacks?.onStateChange?.(state, step, maxSteps);
  };

  try {
    while (step < maxSteps) {
      if (signal.aborted) {
        await adapter.stop();
        return {
          status: 'aborted',
          stepsUsed: step,
          changedPaths: Array.from(changedPaths),
        };
      }

      const preBlocker = adapter.detectBlocker();
      if (preBlocker) {
        setState('error');
        return {
          status: 'blocker',
          blocker: preBlocker,
          stepsUsed: step,
          error: `Host blocked: ${preBlocker}`,
          changedPaths: Array.from(changedPaths),
        };
      }

      step += 1;
      setState('sending');
      await adapter.send(outgoingPrompt);

      setState('waiting');
      await adapter.waitForCompletion({
        timeoutMs,
        signal,
        onProgress: callbacks?.onProgress,
      });

      if (signal.aborted) {
        await adapter.stop();
        return {
          status: 'aborted',
          stepsUsed: step,
          changedPaths: Array.from(changedPaths),
        };
      }

      setState('parsing');
      const reply = adapter.getLastAssistantMessage();
      if (!reply) {
        consecutiveProtocolFailures += 1;
        setState('error');
        return {
          status: 'protocol_failure',
          stepsUsed: step,
          canRetryProtocol: consecutiveProtocolFailures < MAX_CONSECUTIVE_PROTOCOL_FAILURES,
          error: 'No assistant reply found.',
          changedPaths: Array.from(changedPaths),
        };
      }

      const parsed = parseProtocolReply(reply, currentNonce);
      const isProtocolInvalid =
        !parsed.hasProtocolBlock || (parsed.actions.length === 0 && parsed.errors.length > 0);

      if (isProtocolInvalid) {
        consecutiveProtocolFailures += 1;

        if (params.autoRecoverProtocol) {
          const cleanProse = reply.text.trim();
          const hasDummyNonce = /@@[ \t]*000000\b/.test(reply.text);
          const hasDirectiveAttempt = /^[ \t]*@@/m.test(reply.text);
          const hasCodeDump = (reply.codeBlocks?.length ?? 0) > 0 || /```/.test(reply.text);

          if (consecutiveProtocolFailures === 1 && step < maxSteps) {
            setState('feedback');
            currentNonce = generateNonce();
            outgoingPrompt = buildProtocolCorrectionPrompt(currentNonce);
            continue;
          }

          if (
            cleanProse.length > 0 &&
            !hasDummyNonce &&
            !hasDirectiveAttempt &&
            !hasCodeDump
          ) {
            callbacks?.onStepOutput?.({
              step,
              maxSteps,
              state: 'applying',
              sayText: cleanProse,
              cards: [],
              filesChanged: false,
            });
            setState('done');
            return {
              status: 'done',
              stepsUsed: step,
              changedPaths: Array.from(changedPaths),
            };
          }
        }

        setState('error');
        return {
          status: 'protocol_failure',
          stepsUsed: step,
          canRetryProtocol: consecutiveProtocolFailures < MAX_CONSECUTIVE_PROTOCOL_FAILURES,
          error: parsed.errors[0] ?? 'Model did not follow the protocol.',
          changedPaths: Array.from(changedPaths),
        };
      }

      consecutiveProtocolFailures = 0;

      // Loop guard: identical consecutive non-empty action sets
      const actionSig = JSON.stringify(parsed.actions);
      if (parsed.actions.length > 0 && lastActionSignature === actionSig) {
        setState('error');
        return {
          status: 'error',
          stepsUsed: step,
          error: 'Loop guard triggered: model repeated identical actions consecutively.',
          changedPaths: Array.from(changedPaths),
        };
      }
      lastActionSignature = actionSig;

      const sayText = parsed.actions
        .filter((a): a is Extract<SaddleAction, { type: 'say' }> => a.type === 'say')
        .map((a) => a.text)
        .filter(Boolean)
        .join('\n\n');

      const previews = await previewActionBatch(fs, parsed.actions);
      let approvedIndices: Set<number> | undefined;

      if (
        approvalMode === 'ask' &&
        hasApprovalRequiredActions(parsed.actions) &&
        callbacks?.requestApproval
      ) {
        setState('approval');
        const decision = await callbacks.requestApproval(previews);
        if (signal.aborted) {
          return {
            status: 'aborted',
            stepsUsed: step,
            changedPaths: Array.from(changedPaths),
          };
        }
        if (decision === null) {
          const rejectedResults = parsed.actions
            .filter((a) => a.type !== 'say' && a.type !== 'done')
            .map((a) => ({
              verb: a.type,
              path: 'path' in a ? a.path : a.type === 'run' ? a.cmd : undefined,
              ok: false,
              reason: 'Rejected by user',
            }));
          callbacks?.onStepOutput?.({
            step,
            maxSteps,
            state: 'done',
            sayText,
            cards: buildCardsFromBatch(
              previews,
              {
                results: rejectedResults,
                listResults: [],
                globResults: [],
                grepResults: [],
                checkResults: [],
                runResults: [],
              },
              parsed.actions,
            ),
            historyBatch: null,
            filesChanged: false,
          });
          setState('done');
          return {
            status: 'done',
            stepsUsed: step,
            changedPaths: Array.from(changedPaths),
          };
        }
        approvedIndices = decision;
      }

      setState('applying');
      const batchOut = await applyActionBatch(fs, parsed.actions, step, approvedIndices, {
        runCommand,
      });
      if (batchOut.filesChanged) {
        filesChangedSinceLastTree = true;
        for (let i = 0; i < parsed.actions.length; i += 1) {
          const act = parsed.actions[i]!;
          if (act.type === 'move') {
            changedPaths.add(act.to);
          } else if (
            act.type === 'write' ||
            act.type === 'edit' ||
            act.type === 'delete'
          ) {
            changedPaths.add(act.path);
          }
        }
      }

      if (batchOut.todoItems) {
        callbacks?.onTodoUpdate?.(batchOut.todoItems);
      }

      const cards = buildCardsFromBatch(previews, batchOut, parsed.actions);
      callbacks?.onStepOutput?.({
        step,
        maxSteps,
        state: 'applying',
        sayText,
        cards,
        historyBatch: batchOut.historyBatch,
        filesChanged: batchOut.filesChanged,
      });

      const hasInspectActions =
        parsed.actions.some(
          (a) =>
            a.type === 'read' ||
            a.type === 'list' ||
            a.type === 'glob' ||
            a.type === 'grep',
        ) ||
        batchOut.readResults.length > 0 ||
        batchOut.listResults.length > 0 ||
        batchOut.globResults.length > 0 ||
        batchOut.grepResults.length > 0;
      const hasDoneDirective = parsed.actions.some((a) => a.type === 'done');
      const hasExecVerification =
        parsed.actions.some((a) => a.type === 'check' || a.type === 'run') ||
        batchOut.checkResults.length > 0 ||
        batchOut.runResults.length > 0;
      const hasActionFailures = batchOut.results.some((r) => !r.ok);
      const hasParseErrors = parsed.errors.length > 0;

      if (parsed.truncated) {
        consecutiveTruncations += 1;
        if (consecutiveTruncations > MAX_TRUNCATION_CONTINUES) {
          setState('error');
          return {
            status: 'error',
            stepsUsed: step,
            error: 'Reply remained truncated after 3 continuation attempts.',
            changedPaths: Array.from(changedPaths),
          };
        }
      } else {
        consecutiveTruncations = 0;
      }

      const needsFeedback =
        hasInspectActions ||
        (hasExecVerification && !hasDoneDirective) ||
        hasActionFailures ||
        hasParseErrors ||
        parsed.truncated;

      if (!needsFeedback) {
        setState('done');
        return {
          status: 'done',
          stepsUsed: step,
          changedPaths: Array.from(changedPaths),
        };
      }

      setState('feedback');
      currentNonce = generateNonce();
      const extraErrors = parsed.errors.map((e) => ({
        verb: 'say' as const,
        ok: false,
        reason: e,
      }));
      const treeText = filesChangedSinceLastTree ? await buildProjectTreeSummary(fs) : undefined;
      filesChangedSinceLastTree = false;

      const extraNotice =
        step === maxSteps - 1 ? buildMaxStepsWrapUpNotice(currentNonce) : undefined;

      outgoingPrompt = formatFeedbackMessage({
        nextNonce: currentNonce,
        results: [...batchOut.results, ...extraErrors],
        readResults: batchOut.readResults,
        listResults: batchOut.listResults,
        globResults: batchOut.globResults,
        grepResults: batchOut.grepResults,
        checkResults: batchOut.checkResults,
        runResults: batchOut.runResults,
        truncatedNotice: parsed.truncated,
        treeText,
        extraNotice,
      });
    }

    setState('error');
    return {
      status: 'error',
      stepsUsed: step,
      error: `Reached maximum steps (${maxSteps}).`,
      changedPaths: Array.from(changedPaths),
    };
  } catch (err) {
    if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      return {
        status: 'aborted',
        stepsUsed: step,
        changedPaths: Array.from(changedPaths),
      };
    }
    const postBlocker = adapter.detectBlocker();
    if (postBlocker) {
      setState('error');
      return {
        status: 'blocker',
        blocker: postBlocker,
        stepsUsed: step,
        error: err instanceof Error ? err.message : String(err),
        changedPaths: Array.from(changedPaths),
      };
    }
    setState('error');
    return {
      status: 'error',
      stepsUsed: step,
      error: err instanceof Error ? err.message : String(err),
      changedPaths: Array.from(changedPaths),
    };
  }
}
