import { useState } from 'preact/hooks';
import type { DiffLine } from '../core/actions';
import { formatBytes } from '../core/tree';
import type { SessionActionCard } from '../store/projects';

export function DiffBlock({ diff }: { diff: DiffLine[] }) {
  return (
    <div class="diff-view">
      {diff.map((line, i) => {
        const prefix = line.kind === 'add' ? '+ ' : line.kind === 'remove' ? '- ' : '  ';
        const cls =
          line.kind === 'add'
            ? 'diff-line-add'
            : line.kind === 'remove'
              ? 'diff-line-remove'
              : 'diff-line-context';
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

  return (
    <div class="action-card">
      <button
        type="button"
        class="action-card-head"
        aria-expanded={expanded}
        onClick={() => {
          if (hasDiff) {
            setExpanded((v) => !v);
            onSelectDiff?.(card);
          }
        }}
      >
        <span class="action-card-left">
          <span class="verb-badge">{card.verb}</span>
          {card.path && <span class="action-path">{card.path}</span>}
          {typeof card.sizeBytes === 'number' && (
            <span class="step-badge">{formatBytes(card.sizeBytes)}</span>
          )}
        </span>
        <span class={card.ok ? 'pill pill-ok' : 'pill pill-err'}>
          {card.ok ? '✓ ok' : `✗ ${card.reason ?? 'err'}`}
        </span>
      </button>
      {expanded && card.diff && <DiffBlock diff={card.diff} />}
    </div>
  );
}
