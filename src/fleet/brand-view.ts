/** Brand knowledge in the client's store (TASK-738): pure, no DOM. */
import type { BrandKnowledge, BrandPreview, KnowledgeEvent } from './protocol.ts';

export interface KnowledgeView {
  /** "Markayı tanı" is switched on. */
  learn: boolean;
  /** The brand this page opened last. */
  open?: BrandKnowledge;
  /** The bridge's last preview for this client, until it is written. */
  preview?: BrandPreview;
  /** Id of the last preview that was written. */
  done?: string;
}

/** `v` unset: no snapshot, or an older bridge; it sends none of these. */
export function applyKnowledge(
  v: KnowledgeView | undefined,
  ev: KnowledgeEvent,
): KnowledgeView | undefined {
  if (!v) return v;
  switch (ev.type) {
    case 'knowledge':
      return { ...v, open: ev.knowledge };
    case 'knowledge-preview':
      return { ...v, preview: ev.preview };
    case 'knowledge-done':
      return { ...v, preview: undefined, done: ev.id };
  }
}
