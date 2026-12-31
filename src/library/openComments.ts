/**
 * Open comments: plain text under group 3, readable by anyone at once (studio/docs/OPEN_COMMENTS.md). A section keeps
 * them in `open`, apart from its coauthor comments: the two kinds can share an id number, and no coauthorship
 * tool may pick these up.
 */
import type { CommentItem, OpenCommentSide } from '../types/comments';
import { mutateRoleToCommentAuthor } from '../types/comments';
import { isDeletedCommentBody } from './commentsVisibility';
import { tryInferZipPayloadCommentType } from './EncodingVerifierUtils';

/** Comments one read asks for: a read that brings them all back may have more after it. */
export const OPEN_COMMENTS_TAKE = 1000;
/** Bodies one request asks for. */
export const OPEN_BODIES_BATCH = 100;
/** Longest text warehouse takes. */
export const OPEN_COMMENT_MAX_LENGTH = 3_000;

const ID_PREFIX = 'open:';

export const openCommentId = (commentId: number): string => `${ID_PREFIX}${commentId}`;
export const isOpenCommentId = (id: string | null | undefined): boolean => String(id ?? '').startsWith(ID_PREFIX);
export const isOpenComment = (comment: Pick<CommentItem, 'id'> | null | undefined): boolean =>
  isOpenCommentId(comment?.id);

/** Side of the replies to a comment of side `side`; comments on the page itself are `higher`. */
export const replySide = (side: OpenCommentSide | undefined): OpenCommentSide =>
  side === 'higher' ? 'lower' : 'higher';

/** The comments of one read of a page or of a comment's replies, as gateway answers. */
export interface OpenCommentsAnswer {
  comments: CommentItem[];
  /** Direct children in this read; the replies further down don't count. */
  rootCount: number;
  error?: string;
}

/** Gateway's comments as store items: plain messages, with no parent on the page itself. */
export const toOpenItems = (comments: unknown): CommentItem[] =>
  (Array.isArray(comments) ? comments as (Omit<CommentItem, 'parentId'> & { parentId?: string | null })[] : [])
    .map(({ parentId, ...comment }) => ({
      ...comment,
      contentType: 'message' as const,
      ...(parentId ? { parentId } : {}),
    }));

export const toOpenAnswer = (data: unknown): OpenCommentsAnswer => {
  const { comments, rootCount, error } = (data ?? {}) as Partial<Record<keyof OpenCommentsAnswer, unknown>>;
  return {
    comments: toOpenItems(comments),
    rootCount: Number(rootCount) || 0,
    ...(typeof error === 'string' && error ? { error } : {}),
  };
};

/** Oldest first; the ones still being saved come last. */
export const sortOpenComments = (comments: CommentItem[]): CommentItem[] => {
  const idOf = ({ commentId = 0 }: CommentItem) => commentId;
  const saved = comments.filter((c) => idOf(c) > 0).sort((a, b) => idOf(a) - idOf(b));
  return [...saved, ...comments.filter((c) => idOf(c) <= 0)];
};

/** The open comments of one section, oldest first. */
export interface OpenCommentsEntry {
  comments: CommentItem[];
  /** How many comments of the page the next read skips: up by 1000 after each full read. */
  skip: number;
  /** The page was read, without an error (missingKind). */
  isRead?: boolean;
}

/** One read of the page, or of the replies to `parentId` (item id). */
export interface OpenCommentsRead extends OpenCommentsAnswer {
  parentId?: string;
  /** What the read skipped. */
  skip: number;
}

/**
 * Merges a read into `open`, in place (a store draft). Comments already there keep their text and how far
 * their replies were paged. A full read moves the next one on; a short one leaves it, to pick up newer comments.
 */
export const mergeOpenRead = (
  open: OpenCommentsEntry,
  { parentId, skip, comments, rootCount, error }: OpenCommentsRead,
): void => {
  const known = new Map(open.comments.map((c) => [c.id, c]));
  const replies = new Map<string, number>();
  comments.forEach((c) => {
    if (c.parentId) replies.set(c.parentId, (replies.get(c.parentId) ?? 0) + 1);
  });
  comments.forEach((incoming) => {
    let comment = known.get(incoming.id);
    if (!comment) {
      const { moreReplies: _more, ...rest } = incoming;
      comment = rest;
      known.set(incoming.id, comment);
    }
    // Its replies stopped short here. Not when they were already being paged.
    if (incoming.moreReplies && comment.replySkip === undefined) {
      comment.moreReplies = true;
      comment.replySkip = Math.floor((replies.get(incoming.id) ?? 0) / OPEN_COMMENTS_TAKE) * OPEN_COMMENTS_TAKE;
    }
  });
  const isFull = rootCount >= OPEN_COMMENTS_TAKE;
  if (!error && !parentId) open.isRead = true;
  if (!error && !parentId && isFull && open.skip === skip) open.skip = skip + OPEN_COMMENTS_TAKE;
  const parent = parentId ? known.get(parentId) : undefined;
  if (!error && parent) {
    parent.moreReplies = isFull;
    parent.replySkip = isFull ? skip + OPEN_COMMENTS_TAKE : skip;
  }
  open.comments = sortOpenComments([...known.values()]);
};

interface SessionIdentity {
  authenticated?: boolean;
  userid?: number;
  mutateRole?: string | null;
}

/** Written by the session user in the active role: the one who can edit it. */
export const ownsOpenComment = (comment: CommentItem, { authenticated, userid, mutateRole }: SessionIdentity): boolean =>
  !!authenticated && comment.userId === userid && comment.userRole === mutateRoleToCommentAuthor(mutateRole ?? null);

/** Admins can delete anyone's open comment, not edit it. */
export const canDeleteAnyOpenComment = (mutateRole: string | null | undefined): boolean => mutateRole === 'ROLE_ADMIN';

/** "Only mine": the session user's comments and the ones above them. */
export const ownOpenCommentsWithParents = (comments: CommentItem[], session: SessionIdentity): CommentItem[] => {
  const byId = new Map(comments.map((c) => [c.id, c]));
  const kept = new Set<string>();
  comments.filter((c) => ownsOpenComment(c, session)).forEach((own) => {
    for (let c: CommentItem | undefined = own; c && !kept.has(c.id); c = c.parentId ? byId.get(c.parentId) : undefined) {
      kept.add(c.id);
    }
  });
  return comments.filter((c) => kept.has(c.id));
};

/** Why a text can't be saved as an open comment, or null. A blank one is the caller's to ignore. */
export const openCommentTextError = (text: string): string | null => {
  const trimmed = text.trim();
  if (/^data:/i.test(trimmed) || tryInferZipPayloadCommentType(trimmed)) {
    return 'Comments that non coauthors can reply to are plain text only: remove the copied content first.';
  }
  if (text.length > OPEN_COMMENT_MAX_LENGTH) {
    return `This comment is too long: ${text.length} characters, the most is ${OPEN_COMMENT_MAX_LENGTH}.`;
  }
  return null;
};

/** Why an open comment takes no replies, or undefined. */
export const openReplyBlockedMessage = (body: string | undefined): string | undefined => {
  if (isDeletedCommentBody(body)) return 'This comment was deleted, so it takes no replies.';
  if (!body) return 'The text of this comment has not loaded yet. Rescan the section, then reply.';
  return undefined;
};

/** Of these comments, the selected ones a bulk delete can take: saved, and written by the session user in the active role. */
export const selectedOwnOpen = (comments: CommentItem[], session: SessionIdentity): CommentItem[] =>
  comments.filter((c) => c.hasMoreReplies && isOpenComment(c) && Number(c.commentId) > 0 && ownsOpenComment(c, session));

/** What gateway answers to a bulk delete: comment ids. */
export interface BarrenOpenAnswer {
  removed: number[];
  hasReplies: number[];
  notFound: number[];
}

export const barrenOpenMessage = ({ removed, hasReplies, notFound }: BarrenOpenAnswer): string => [
  `Deleted ${removed.length} of your open comments.`,
  hasReplies.length > 0 ? `${hasReplies.length} kept: they have replies, delete those one by one.` : '',
  notFound.length > 0 ? `${notFound.length} not found.` : '',
].filter(Boolean).join(' ');

export const NO_OWN_OPEN_SELECTED = 'Delete: none of the selected open comments is yours in your active role.';

/** Asks before a bulk delete of `count` comments. */
export const deleteSelectedOpenText = (count: number): string =>
  `Delete your selected open comments (${count})? The ones without replies disappear for everyone, and you can't take it back. The ones with replies are kept.`;
