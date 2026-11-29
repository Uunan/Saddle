import type { BlockerType, HostAdapter } from '../adapters/types';
import type { ProjectFS } from '../fs/project-fs';
import type { ApprovalMode } from '../store/prefs';
import type { SessionActionCard } from '../store/projects';
import {
  applyActionBatch,
  previewActionBatch,
  type ActionPreview,
  type HistoryBatch,
} from './actions';
import { parseProtocolReply } from './parser';
import {
  buildInitialPrompt,
  buildProtocolCorrectionPrompt,
  buildTurnReminderPrompt,
} from './prompt';
import { formatFeedbackMessage, generateNonce, type SaddleAction } from './protocol';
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
  onStepOutput?: (report: AgentLoopStepReport) => void;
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
  callbacks?: AgentLoopCallbacks;
}

const MAX_TRUNCATION_CONTINUES = 3;
const MAX_CONSECUTIVE_PROTOCOL_FAILURES = 2;

function hasMutatingActions(actions: SaddleAction[]): boolean {
  return actions.some((a) => a.type === 'write' || a.type === 'edit' || a.type === 'delete');
}

function buildCardsFromBatch(
  previews: ActionPreview[],
  results: Awaited<ReturnType<typeof applyActionBatch>>['results'],
  allActions: SaddleAction[],
): SessionActionCard[] {
  const previewByIdx = new Map<number, ActionPreview>(previews.map((p) => [p.index, p]));
  const cards: SessionActionCard[] = [];
  let resultCursor = 0;

  for (let idx = 0; idx < allActions.length; idx += 1) {
    const action = allActions[idx]!;
    if (action.type === 'say' || action.type === 'done') continue;
    const res = results[resultCursor++];
    if (!res) continue;
    const preview = previewByIdx.get(idx);
    const sizeBytes =
      action.type === 'write'
        ? new TextEncoder().encode(action.content).byteLength
        : preview?.newContent != null
          ? new TextEncoder().encode(preview.newContent).byteLength
          : undefined;
    cards.push({
      verb: res.verb,
      path: res.path,
      sizeBytes,
      ok: res.ok,
      reason: res.reason,
      diff: preview?.diff,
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
    const instructionsMd = (await fs.exists('SADDLE.md'))
      ? await fs.readText('SADDLE.md')
      : undefined;
    const treeText = await buildProjectTreeSummary(fs);
    outgoingPrompt = buildInitialPrompt({
      nonce: currentNonce,
      instructionsMd,
      treeText,
      userRequest,
    });
  } else {
    const treeText = await buildProjectTreeSummary(fs);
    outgoingPrompt = buildTurnReminderPrompt({
      nonce: currentNonce,
      treeText,
      userMessage: userRequest,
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
      await adapter.waitForCompletion({ timeoutMs, signal });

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

      if (approvalMode === 'ask' && hasMutatingActions(parsed.actions) && callbacks?.requestApproval) {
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
          // User rejected the whole batch: stop loop cleanly and record cards as rejected.
          const rejectedResults = parsed.actions
            .filter((a) => a.type !== 'say' && a.type !== 'done')
            .map((a) => ({
              verb: a.type,
              path: 'path' in a ? a.path : undefined,
              ok: false,
              reason: 'Rejected by user',
            }));
          callbacks?.onStepOutput?.({
            step,
            maxSteps,
            state: 'done',
            sayText,
            cards: buildCardsFromBatch(previews, rejectedResults, parsed.actions),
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
      const batchOut = await applyActionBatch(fs, parsed.actions, step, approvedIndices);
      if (batchOut.filesChanged) {
        filesChangedSinceLastTree = true;
        for (const r of batchOut.results) {
          if (r.ok && r.path && (r.verb === 'write' || r.verb === 'edit' || r.verb === 'delete')) {
            changedPaths.add(r.path);
          }
        }
      }

      const cards = buildCardsFromBatch(previews, batchOut.results, parsed.actions);
      callbacks?.onStepOutput?.({
        step,
        maxSteps,
        state: 'applying',
        sayText,
        cards,
        historyBatch: batchOut.historyBatch,
        filesChanged: batchOut.filesChanged,
      });

      const hasReadsOrLists =
        parsed.actions.some((a) => a.type === 'read' || a.type === 'list') ||
        batchOut.readResults.length > 0 ||
        batchOut.listResults.length > 0;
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
        hasReadsOrLists || hasActionFailures || hasParseErrors || parsed.truncated;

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

      outgoingPrompt = formatFeedbackMessage({
        nextNonce: currentNonce,
        results: [...batchOut.results, ...extraErrors],
        readResults: batchOut.readResults,
        listResults: batchOut.listResults,
        truncatedNotice: parsed.truncated,
        treeText,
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
