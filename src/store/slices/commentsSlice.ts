import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import type { RootState } from '../types';
import { CommentItem, mutateRoleToCommentAuthor, parseCommentId, type OpenCommentSide } from '../../types/comments';
import {
  deleteBarrenOpen,
  fetchCommentsBody,
  fetchCommentsTree,
  fetchOpenBodies,
  removeDeletedOpenComment,
  saveOpenComment,
  saveOpenEdit,
  type CommentsBodyFetchSource,
  type SaveOpenEditArg,
} from '../thunks/commentsRequests';
import { signedOut } from './sessionSlice';
import {
  isOpenCommentId,
  mergeOpenRead,
  openCommentId,
  replySide,
  sortOpenComments,
  type OpenCommentsEntry,
  type OpenCommentsRead,
} from '../../library/openComments';
import { isDeletedCommentBody } from '../../library/commentsVisibility';
import type { OpenPageQuery } from '../../library/comments-api-trees';
import { placeByTitle } from '../../library/commentParentType';
import { applyMoreReplies } from '../../library/commentsDisplay';
import { applyCommentsKind, commentsKindOf, type CommentsKind } from '../../library/commentsKind';
import { nextCommentsReadMode, readParentOf, type CommentsReadMode } from '../../library/commentsReadMode';

export type CommentsFor = 'course' | 'quiz' | 'tutorial';

export interface CommentsEntry {
  /** Which comments are shown and read (heading's first icon). Unset: open ones. */
  kind?: CommentsKind;
  /** A read of the section's comments is in flight: the kind icon waits for it. */
  reading?: boolean;
  isOpen: boolean | undefined;
  showSubmitHeading: boolean;
  comments: CommentItem[];
  parentIDs: number[];
  /**
   * This section's own read mode (tree and body fetches). Unset: the default (see
   * effectiveCommentsReadMode).
   */
  readMode?: CommentsReadMode;
  /** The last tree read completed under each parent (commentsReadKey): repeating it only asks for newer comments. */
  readKeys?: string[];
  /**
   * Queues of body fetches in flight in this section, by heading loader: `auto` (auto + rescan
   * sources, the rescan bubble) and `selected` (the selected comments' refresh bubble).
   */
  bodyFetching?: { auto: number; selected: number };
  /** Comments non coauthors can reply to (studio/docs/OPEN_COMMENTS.md). */
  open?: OpenCommentsEntry;
}

type CommentsByKey = Record<number, CommentsEntry>;

/** A new open comment the server did not save. */
export interface FailedComment extends CommentsSection {
  id: string;
  body: string;
  reason: string;
}

/** An open comment's edit or delete the server did not save. */
export interface FailedEdit extends SaveOpenEditArg {
  reason: string;
}

export interface CommentsState {
  course: CommentsByKey;
  tutorial: CommentsByKey;
  quiz: CommentsByKey;
  /** Shown in FailedCommentDialog; closing it removes that comment from the store. */
  failedComment: FailedComment | null;
  /** Shown in FailedEditDialog until the user retries the edit or discards it. */
  failedEdit: FailedEdit | null;
}

/** One content's comments section. */
export interface CommentsSection {
  _for: CommentsFor;
  commentsId: number;
}

const initialState: CommentsState = {
  course: {},
  tutorial: {},
  quiz: {},
  failedComment: null,
  failedEdit: null,
};

const newEntry = (isOpen: boolean): CommentsEntry => ({
  isOpen,
  showSubmitHeading: isOpen,
  parentIDs: [],
  comments: [],
});

/** The tree's "0:0" item: base64 of the comma-separated container ids the next fetches start from. */
const extractParentIds = (comments: CommentItem[]): number[] => {
  const special = comments.find((c) => String(c.id) === '0:0');
  if (!special?.body) return [];
  try {
    return atob(special.body)
      .split(',')
      .map((part) => Number(part))
      .filter((n) => Number.isFinite(n));
  } catch {
    return [];
  }
};

/** Equal molds (the same comment under several accounts, e.g. planted ones) show once. */
const moldKey = (c: CommentItem) =>
  `${c.contentType}:${c.commentId ?? parseCommentId(String(c.id)).commentId}`;

/** A comment of a section by item id, coauthor or open. */
const findComment = (entry: CommentsEntry | undefined, id: string): CommentItem | undefined =>
  (isOpenCommentId(id) ? entry?.open?.comments : entry?.comments)?.find((c) => String(c.id) === String(id));

/** Puts a failed edit's comment back to the text it had before. */
const restoreEdit = (state: CommentsState, { _for, commentsId, id, previousBody }: FailedEdit): void => {
  const comment = findComment(state[_for][commentsId], id);
  if (comment) comment.body = previousBody;
};

const removeOpenComment = (state: CommentsState, { _for, commentsId, id }: CommentsSection & { id: string }): void => {
  const open = state[_for][commentsId]?.open;
  if (open) open.comments = open.comments.filter((c) => c.id !== id);
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Now, as the server writes a comment's date. */
const commentDate = (now: Date): string => {
  const two = (value: number) => String(value).padStart(2, '0');
  return `${MONTHS[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()} ${two(now.getHours())}:${two(now.getMinutes())}`;
};

const commentsSlice = createSlice({
  name: 'comments',
  initialState,
  reducers: {
    toggleCommentsOpen(state, action: PayloadAction<CommentsSection>) {
      const { _for, commentsId } = action.payload;
      const entry = state[_for][commentsId];
      if (!entry) {
        state[_for][commentsId] = newEntry(true);
        return;
      }
      entry.isOpen = !entry.isOpen;
      entry.showSubmitHeading = entry.isOpen;
    },
    toggleSubmitHeading(state, action: PayloadAction<CommentsSection>) {
      const { _for, commentsId } = action.payload;
      const entry = state[_for][commentsId];
      if (entry) entry.showSubmitHeading = !entry.showSubmitHeading;
    },
    /** Select / unselect comments (hasMoreReplies): avatar clicks and the heading's select / unselect all. */
    setCommentsSelected(state, action: PayloadAction<CommentsSection & { ids: string[]; selected: boolean }>) {
      const { _for, commentsId, ids, selected } = action.payload;
      const wanted = new Set(ids.map(String));
      const entry = state[_for][commentsId];
      [...(entry?.comments ?? []), ...(entry?.open?.comments ?? [])].forEach((comment) => {
        if (wanted.has(String(comment.id))) comment.hasMoreReplies = selected;
      });
    },
    /** Merges one read of open comments. Ones already here keep their text and their place in the paging. */
    receiveOpenComments(state, action: PayloadAction<CommentsSection & OpenCommentsRead>) {
      const { _for, commentsId } = action.payload;
      const entry = state[_for][commentsId];
      // Signed out or cleared meanwhile.
      if (!entry || entry.isOpen === undefined) return;
      mergeOpenRead((entry.open ??= { comments: [], skip: 0 }), action.payload);
    },
    /** A new open comment or reply, shown at once under a temporary (negative) id: writeOpenComment saves it. */
    addOpenComment(
      state,
      action: PayloadAction<CommentsSection & {
        tempId: number;
        parentId?: string;
        body: string;
        userId: number;
        authorName: string;
        role: string | null;
      }>,
    ) {
      const { _for, commentsId, tempId, parentId, body, userId, authorName, role } = action.payload;
      const entry = state[_for][commentsId];
      if (!entry) return;
      const parentSide: OpenCommentSide | undefined = parentId ? findComment(entry, parentId)?.side : undefined;
      (entry.open ??= { comments: [], skip: 0 }).comments.push({
        id: openCommentId(tempId),
        commentId: tempId,
        side: replySide(parentSide),
        date: commentDate(new Date()),
        body,
        owner: true,
        authorName,
        userId,
        userRole: mutateRoleToCommentAuthor(role),
        contentType: 'message',
        ...(parentId ? { parentId } : {}),
      });
    },
    /** An open comment's new text (`~` deletes it), shown at once: editOpenComment saves it. */
    updateOpenComment(state, action: PayloadAction<CommentsSection & { id: string; body: string }>) {
      const { _for, commentsId, id, body } = action.payload;
      const comment = findComment(state[_for][commentsId], id);
      if (comment) comment.body = body;
    },
    /** FailedCommentDialog closed: the comment goes. */
    closeFailedComment(state) {
      if (state.failedComment) removeOpenComment(state, state.failedComment);
      state.failedComment = null;
    },
    /** FailedEditDialog "Retry": the dialog closes; the retry is a new edit. */
    clearFailedEdit(state) {
      state.failedEdit = null;
    },
    /** FailedEditDialog "Discard edit": the comment goes back to what it was. */
    restoreFailedEdit(state) {
      if (state.failedEdit) restoreEdit(state, state.failedEdit);
      state.failedEdit = null;
    },
    /** Heading icon: the read mode after `current` (the section's effective one); no refetch (the next fetches use it). */
    cycleCommentsReadMode(state, action: PayloadAction<CommentsSection & { current: CommentsReadMode }>) {
      const { _for, commentsId, current } = action.payload;
      const entry = (state[_for][commentsId] ??= newEntry(false));
      entry.readMode = nextCommentsReadMode(current);
    },
    /** Heading's first icon: the comments shown from now on (switchCommentsKind reads the ones not read yet). */
    setCommentsKind(state, action: PayloadAction<CommentsSection & { kind: CommentsKind }>) {
      const { _for, commentsId, kind } = action.payload;
      const entry = state[_for][commentsId];
      if (entry) applyCommentsKind(entry, kind);
    },
    /** Heading loaders: a queue of body fetches started (1) or ended (-1), see bodyFetching. */
    countCommentsBodyFetch(
      state,
      action: PayloadAction<CommentsSection & { source: CommentsBodyFetchSource; step: 1 | -1 }>,
    ) {
      const { _for, commentsId, source, step } = action.payload;
      const entry = state[_for][commentsId];
      if (!entry) return;
      const counts = (entry.bodyFetching ??= { auto: 0, selected: 0 });
      const key = source === 'selected' ? 'selected' : 'auto';
      counts[key] = Math.max(0, counts[key] + step);
    },
    /**
     * Heading's x badge: drops every comment of this content from the store (nothing is deleted on the
     * server). parentIDs stay, and isOpen goes back to undefined so the next open refetches.
     */
    clearContentComments(state, action: PayloadAction<CommentsSection>) {
      const { _for, commentsId } = action.payload;
      const entry = state[_for][commentsId];
      if (!entry) return;
      entry.isOpen = undefined;
      entry.showSubmitHeading = false;
      entry.comments = [];
      delete entry.open;
      delete entry.kind;
      delete entry.reading;
      delete entry.readKeys;
    },
  },
  extraReducers: (builder) => {
    builder.addCase(signedOut, () => initialState);
    builder.addCase(fetchCommentsTree.pending, (state, action) => {
      const { _for, commentsId, payload } = action.meta.arg;
      const entry = state[_for][commentsId];
      if (entry && payload.kind) entry.reading = true;
    });
    builder.addCase(fetchCommentsTree.fulfilled, (state, action) => {
      const { _for, commentsId, userId, readKey } = action.meta.arg;
      const entry = state[_for][commentsId];
      // Signed out or cleared meanwhile.
      if (!entry || entry.isOpen === undefined) return;
      const { comments, open, error } = action.payload;
      if (action.meta.arg.payload.kind) delete entry.reading;
      if (open) mergeOpenRead((entry.open ??= { comments: [], skip: 0 }), { ...open, skip: (action.meta.arg.payload.open as OpenPageQuery).skip });
      entry.parentIDs = [...new Set([...entry.parentIDs, ...extractParentIds(comments)])];
      entry.showSubmitHeading = entry.isOpen;
      // One reader per parent, the last one: after a switch the next read starts over, or a comment only that
      // reader sees, posted before the latest one loaded, would never come.
      const readParent = readKey && readParentOf(readKey);
      // A read that failed says nothing about what is there.
      if (readKey && readParent && !error)
        entry.readKeys = [...(entry.readKeys ?? []).filter((key) => readParentOf(key) !== readParent), readKey];
      const ids = new Set(entry.comments.map((c) => String(c.id)));
      const molds = new Set(entry.comments.map(moldKey));
      if (!error) applyMoreReplies(entry.comments, comments, moldKey, readParent);
      // Tree rows are skeletons: never let one replace a comment already here, or its body would be wiped.
      for (const comment of comments) {
        const id = String(comment.id);
        if (id === '0:0' || ids.has(id) || molds.has(moldKey(comment))) continue;
        ids.add(id);
        molds.add(moldKey(comment));
        // Replies come back under the anonymous user (-1:<comment id>); the parent's own id has its user's.
        const parentNum = userId && comment.parentId?.startsWith('-1:') ? Number(comment.parentId.slice(3)) : 0;
        entry.comments.push(parentNum > 0 ? { ...comment, parentId: `${userId}:${parentNum}` } : comment);
      }
    });
    // Failed: "show more comments" comes back, so it can be retried.
    builder.addCase(fetchCommentsTree.rejected, (state, action) => {
      const { _for, commentsId, payload } = action.meta.arg;
      const entry = state[_for][commentsId];
      if (!entry) return;
      entry.showSubmitHeading = !!entry.isOpen;
      if (payload.kind) delete entry.reading;
    });
    builder.addCase(saveOpenComment.fulfilled, (state, action) => {
      const { _for, commentsId, tempId } = action.meta.arg;
      const open = state[_for][commentsId]?.open;
      const comment = open?.comments.find((c) => c.id === tempId);
      if (!open || !comment) return;
      const id = openCommentId(action.payload.id);
      // A read brought it in before its save answered: one of them is enough.
      if (open.comments.some((c) => c.id === id)) {
        open.comments = open.comments.filter((c) => c.id !== tempId);
        return;
      }
      comment.id = id;
      comment.commentId = action.payload.id;
      open.comments = sortOpenComments(open.comments);
    });
    builder.addCase(saveOpenComment.rejected, (state, action) => {
      const { _for, commentsId, tempId } = action.meta.arg;
      const comment = findComment(state[_for][commentsId], tempId);
      if (!comment) return;
      // One dialog: the comment it showed goes, as when it is closed.
      if (state.failedComment) removeOpenComment(state, state.failedComment);
      state.failedComment = { _for, commentsId, id: tempId, body: comment.body, reason: action.payload ?? 'unknown error' };
    });
    builder.addCase(saveOpenEdit.fulfilled, (state, action) => {
      if (state.failedEdit?.id === action.meta.arg.id) state.failedEdit = null;
      if (action.payload.removed) removeOpenComment(state, action.meta.arg);
    });
    builder.addCase(removeDeletedOpenComment.fulfilled, (state, action) => {
      removeOpenComment(state, action.meta.arg);
    });
    builder.addCase(deleteBarrenOpen.fulfilled, (state, action) => {
      const { _for, commentsId } = action.meta.arg;
      action.payload.removed.forEach((id) => removeOpenComment(state, { _for, commentsId, id: openCommentId(id) }));
    });
    builder.addCase(saveOpenEdit.rejected, (state, action) => {
      const { _for, commentsId, id, body } = action.meta.arg;
      // Signed out or cleared meanwhile.
      if (!findComment(state[_for][commentsId], id)) return;
      if (state.failedEdit && state.failedEdit.id !== id) restoreEdit(state, state.failedEdit);
      state.failedEdit = { ...action.meta.arg, reason: action.payload ?? 'unknown error' };
      // A delete that was not saved: the comment is back at once, the dialog still offers to retry it.
      if (isDeletedCommentBody(body)) restoreEdit(state, state.failedEdit);
    });
    builder.addCase(fetchOpenBodies.fulfilled, (state, action) => {
      const { _for, commentsId } = action.meta.arg;
      const known = new Map((state[_for][commentsId]?.open?.comments ?? []).map((c) => [c.id, c]));
      action.payload.forEach(({ id, body, date, authorName, userId, userRole }) => {
        const comment = known.get(id);
        if (comment) Object.assign(comment, { body, date, authorName, userId, userRole });
      });
    });
    builder.addCase(fetchCommentsBody.fulfilled, (state, action) => {
      const { _for, commentsId } = action.meta.arg;
      const entry = state[_for][commentsId];
      if (!entry) return;
      for (const incoming of action.payload) {
        const existing = entry.comments.find((c) => String(c.id) === String(incoming.id));
        if (existing) Object.assign(existing, incoming);
      }
      // The body's title says what the comment answers: its skeleton may have come under the wrong parent.
      entry.comments = placeByTitle(
        entry.comments,
        new Set(action.payload.map((comment) => String(comment.id))),
        { type: _for, id: commentsId },
      );
    });
  },
});

export const {
  toggleCommentsOpen,
  toggleSubmitHeading,
  setCommentsSelected,
  receiveOpenComments,
  addOpenComment,
  updateOpenComment,
  closeFailedComment,
  clearFailedEdit,
  restoreFailedEdit,
  cycleCommentsReadMode,
  setCommentsKind,
  countCommentsBodyFetch,
  clearContentComments,
} = commentsSlice.actions;

const EMPTY_COMMENTS: CommentItem[] = [];

export const selectCommentsFor =
  (_for: CommentsFor, commentsId: number) =>
    (state: RootState): CommentItem[] =>
      state.comments[_for]?.[commentsId]?.comments ?? EMPTY_COMMENTS;

export const selectOpenCommentsFor =
  (_for: CommentsFor, commentsId: number) =>
    (state: RootState): CommentItem[] =>
      state.comments[_for]?.[commentsId]?.open?.comments ?? EMPTY_COMMENTS;

export const selectCommentsKind =
  (_for: CommentsFor, commentsId: number) =>
    (state: RootState): CommentsKind => commentsKindOf(state.comments[_for]?.[commentsId]);

export const selectIsCommentsReading =
  (_for: CommentsFor, commentsId: number) =>
    (state: RootState): boolean => !!state.comments[_for]?.[commentsId]?.reading;

export const selectIsCommentsOpen =
  (_for: CommentsFor, commentsId: number) =>
    (state: RootState): boolean | undefined =>
      state.comments[_for]?.[commentsId]?.isOpen;

export const selectShouldShowSubmitHeading =
  (_for: CommentsFor, commentsId: number) =>
    (state: RootState): boolean =>
      state.comments[_for]?.[commentsId]?.showSubmitHeading ?? false;

/** Select a single comment by id. Use in a component so only that row re-renders when the comment changes. */
export const selectCommentById =
  (_for: CommentsFor, commentsId: number, id: string) =>
    (state: RootState): CommentItem | undefined =>
      findComment(state.comments[_for]?.[commentsId], id);

export default commentsSlice.reducer;
