import { useState } from 'preact/hooks';
import type { DiffLine } from '../core/actions';
import { formatBytes } from '../core/tree';
import type { SessionActionCard } from '../store/projects';

function VerbIcon({ verb }: { verb: SessionActionCard['verb'] }) {
  if (verb === 'run') {
    return (
      <svg
        class="verb-icon"
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <polyline points="4 17 10 11 4 5" />
        <line x1="12" y1="19" x2="20" y2="19" />
      </svg>
    );
  }
  if (verb === 'glob' || verb === 'grep') {
    return (
      <svg
        class="verb-icon"
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="8" />
        <line x1="21" y1="21" x2="16.65" y2="16.65" />
      </svg>
    );
  }
  if (verb === 'check') {
    return (
      <svg
        class="verb-icon"
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    );
  }
  return (
    <svg
      class="verb-icon"
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
    </svg>
  );
}

export function DiffBlock({ diff }: { diff: DiffLine[] }) {
  return (
    <div class="diff-view">
      {diff.map((line, i) => {
        const prefix = line.kind === 'add' ? '+ ' : line.kind === 'remove' ? '- ' : '  ';
        const cls =
          line.kind === 'add'
            ? 'diff-line diff-line-add'
            : line.kind === 'remove'
              ? 'diff-line diff-line-remove'
              : 'diff-line diff-line-context';
        return (
          <div key={i} class={cls}>
            {prefix}
            {line.text}
          </div>
        );
      })}
    </div>
  );
}

export function ActionCardView({
  card,
  onSelectDiff,
}: {
  card: SessionActionCard;
  onSelectDiff?: (card: SessionActionCard) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const hasDiff = Boolean(card.diff && card.diff.length > 0);
  const hasDetail = Boolean(card.detail && card.detail.length > 0);
  const expandable = hasDiff || hasDetail;

  return (
    <div class="action-card" data-expanded={expanded ? 'true' : 'false'}>
      <button
        type="button"
        class="action-card-head"
        aria-expanded={expanded}
        onClick={() => {
          if (expandable) {
            setExpanded((v) => !v);
            if (hasDiff) onSelectDiff?.(card);
          }
        }}
      >
        <span class="action-card-left">
          <VerbIcon verb={card.verb} />
          <span class="verb-badge">{card.verb}</span>
          {card.path && <span class="action-path">{card.path}</span>}
          {typeof card.sizeBytes === 'number' && (
            <span class="step-badge">{formatBytes(card.sizeBytes)}</span>
          )}
          {card.diffStats && (
            <span class="diff-stats">
              {card.diffStats.added > 0 && <span class="stat-add">+{card.diffStats.added}</span>}
              {card.diffStats.removed > 0 && <span class="stat-del">-{card.diffStats.removed}</span>}
            </span>
          )}
        </span>
        <span class="action-card-right">
          <span class={card.ok ? 'status-chip status-chip-ok' : 'status-chip status-chip-err'}>
            {card.ok ? (card.reason ? `✓ ${card.reason}` : '✓') : `✗ ${card.reason ?? 'err'}`}
          </span>
          {expandable && (
            <span class="chevron" aria-hidden="true">
              ›
            </span>
          )}
        </span>
      </button>
      {expanded && card.diff && card.diff.length > 0 && <DiffBlock diff={card.diff} />}
      {expanded && card.detail && <pre class="detail-output">{card.detail}</pre>}
    </div>
  );
}
