/**
 * Which comments a section shows and reads: the first icon of its heading (studio/docs/OPEN_COMMENTS.md). Each section has its own;
 * unset, it is `open`.
 */
import type { CommentItem } from '../types/comments';

export type CommentsKind = 'open' | 'coauthor' | 'both';

/** Click order of the heading icon. */
const NEXT_KIND: Record<CommentsKind, CommentsKind> = { open: 'coauthor', coauthor: 'both', both: 'open' };

export const nextCommentsKind = (kind: CommentsKind): CommentsKind => NEXT_KIND[kind];

export const showsOpen = (kind: CommentsKind): boolean => kind !== 'coauthor';
export const showsCoauthor = (kind: CommentsKind): boolean => kind !== 'open';

/** Write box: the section stopped showing open comments. */
export const SHOW_OPEN_FIRST_NOTICE = 'Show open comments, or both, with the first icon of the comments heading first.';

interface KindSection {
  kind?: CommentsKind;
  comments: CommentItem[];
  readKeys?: string[];
  open?: { comments: CommentItem[]; isRead?: boolean };
}

export const commentsKindOf = (section: KindSection | undefined): CommentsKind => section?.kind ?? 'open';

/** What showing `kind` still has to read; undefined when each part of it was read before. */
export const missingKind = (section: KindSection | undefined, kind: CommentsKind): CommentsKind | undefined => {
  const needsOpen = showsOpen(kind) && !section?.open?.isRead;
  // readKeys names the parent of each coauthor read last (commentsReadKey).
  const needsCoauthor = showsCoauthor(kind) && !section?.readKeys?.some((key) => key.endsWith('|root'));
  if (needsOpen && needsCoauthor) return 'both';
  if (needsOpen) return 'open';
  return needsCoauthor ? 'coauthor' : undefined;
};

/** Shows `kind`, in place (a store draft). The comments it hides are unselected: no tool acts on one out of sight. */
export const applyCommentsKind = (section: KindSection, kind: CommentsKind): void => {
  section.kind = kind;
  const hidden = [
    ...(showsOpen(kind) ? [] : section.open?.comments ?? []),
    ...(showsCoauthor(kind) ? [] : section.comments),
  ];
  hidden.forEach((comment) => {
    if (comment.hasMoreReplies) comment.hasMoreReplies = false;
  });
};
