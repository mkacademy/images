import { createAsyncThunk } from '@reduxjs/toolkit';
import { jsonHeaders } from '../../library/ThunksUtils';
import { timeout } from '../../utils';
import { commentsPath, type CommentsTreePath, type CommentsTreePayload } from '../../library/comments-api-trees';
import { commentsbodyPath, type CommentsBodyPath, type CommentbodyArgs } from '../../library/comments-api-body';
import type { CommentItem, OpenCommentSide } from '../../types/comments';
import { DELETED_COMMENT_BODY } from '../../library/commentsVisibility';
import { OPEN_COMMENTS_TAKE, toOpenAnswer, toOpenItems, type BarrenOpenAnswer, type OpenCommentsAnswer } from '../../library/openComments';
import type { CommentsFor } from '../slices/commentsSlice';
import type { RootState } from '../types';

async function postJson(url: string, body: unknown, group: string, signal?: AbortSignal, waitMs: number = timeout): Promise<unknown> {
  const controller = new AbortController();
  signal?.addEventListener('abort', () => controller.abort());
  const timeoutId = setTimeout(() => controller.abort(), waitMs);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { ...jsonHeaders, group },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(errorText || `Request failed (${response.status})`);
    }
    return await response.json();
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw new Error(`no answer in ${waitMs / 1000} s`);
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

const commentsOf = (data: unknown): CommentItem[] => {
  const comments = Array.isArray(data) ? data : (data as { comments?: unknown } | null)?.comments;
  // Validation errors come back as [{ param, message }].
  if (!Array.isArray(comments) || (comments[0] && 'param' in comments[0] && 'message' in comments[0]))
    throw new Error('Invalid comments response format');
  return comments as CommentItem[];
};

const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Comments fetch failed');

export interface FetchCommentsTreeArg {
  _for: CommentsFor;
  commentsId: number;
  /** Reply trees: the parent comment's user id (root comments have none). */
  userId?: number;
  path: CommentsTreePath;
  payload: CommentsTreePayload;
  /** This read in the section's readKeys once it succeeds (commentsReadKey); not sent. */
  readKey?: string;
}

/** The coauthor comments of one read, and a section read's page of open comments when it asked for them (`payload.kind`). */
export interface CommentsTreeAnswer {
  comments: CommentItem[];
  open?: OpenCommentsAnswer;
  /** Why the tree is missing, when only the open comments came. */
  error?: string;
}

/** One comments tree (root or replies), as skeletons: no body, author name or date yet. */
export const fetchCommentsTree = createAsyncThunk<CommentsTreeAnswer, FetchCommentsTreeArg, { rejectValue: string }>(
  'comments/fetchCommentsTree',
  async ({ path, payload }, { rejectWithValue }) => {
    try {
      const data = await postJson(commentsPath(path), payload, jsonHeaders.group);
      const { open, error } = (Array.isArray(data) || !data ? {} : data) as { open?: unknown; error?: string };
      return { comments: commentsOf(data), ...(open ? { open: toOpenAnswer(open) } : {}), ...(error ? { error } : {}) };
    } catch (error) {
      return rejectWithValue(messageOf(error));
    }
  },
);

/**
 * Who started a body fetch, for the heading's loaders: `auto` (bodies after a tree loads) and `rescan`
 * spin the rescan bubble; `selected` (the selected comments' refresh bubble) spins that one.
 */
export type CommentsBodyFetchSource = 'auto' | 'rescan' | 'selected';

export interface FetchCommentsBodyArg {
  _for: CommentsFor;
  commentsId: number;
  path: CommentsBodyPath;
  payload: CommentbodyArgs;
}

export const fetchCommentsBody = createAsyncThunk<CommentItem[], FetchCommentsBodyArg, { rejectValue: string }>(
  'comments/fetchCommentsBody',
  // Aborted when the section is cleared (comments.ts).
  async ({ path, payload }, { rejectWithValue, signal }) => {
    try {
      return commentsOf(await postJson(commentsbodyPath(path), payload, jsonHeaders.group, signal));
    } catch (error) {
      return rejectWithValue(messageOf(error));
    }
  },
);

/** Group of open comments, which every session may use. */
const OPEN_COMMENTS_GROUP = '3';

export interface FetchOpenRepliesArg {
  parentId: number;
  /** The parent's own side. */
  side: OpenCommentSide;
  skip: number;
}

/** "show more replies" of an open comment. A partial read answers with its `error` and what it did get. */
export const fetchOpenReplies = createAsyncThunk<OpenCommentsAnswer, FetchOpenRepliesArg, { rejectValue: string }>(
  'openComments/fetchReplies',
  async (arg, { rejectWithValue }) => {
    try {
      return toOpenAnswer(await postJson(commentsPath('/open/replies'), { ...arg, take: OPEN_COMMENTS_TAKE }, OPEN_COMMENTS_GROUP));
    } catch (error) {
      return rejectWithValue(messageOf(error));
    }
  },
);

export interface FetchOpenBodiesArg {
  _for: CommentsFor;
  commentsId: number;
  higher: number[];
  lower: number[];
}

export const fetchOpenBodies = createAsyncThunk<CommentItem[], FetchOpenBodiesArg, { rejectValue: string }>(
  'openComments/fetchBodies',
  async ({ higher, lower }, { rejectWithValue, signal }) => {
    try {
      return toOpenItems(commentsOf(await postJson(commentsPath('/open/bodies'), { higher, lower }, OPEN_COMMENTS_GROUP, signal)));
    } catch (error) {
      return rejectWithValue(messageOf(error));
    }
  },
);

/** How long a new comment waits for its id, and an edit for its answer (as in studio). */
const SAVE_TIMEOUT_MS = 15_000;
const EDIT_TIMEOUT_MS = 300_000;

export interface SavedOpenComment {
  id: number;
  side: OpenCommentSide;
  /** A delete took the comment off its thread: it had no replies. */
  removed?: boolean;
}

/** A save or update, as the session user in the role picked at login. Gateway answers a refusal with 200 and the reason. */
const postOpenWrite = async (route: 'save' | 'update', body: object, state: RootState, waitMs: number): Promise<SavedOpenComment> => {
  const { curToken, fetchRole } = state.session;
  const answer = (await postJson(
    commentsPath(`/open/${route}`),
    { ...body, curToken: curToken ?? null, mutateRole: fetchRole ?? null },
    OPEN_COMMENTS_GROUP,
    undefined,
    waitMs,
  )) as (Partial<SavedOpenComment> & { error?: string }) | null;
  if (answer?.error || !answer?.id) throw new Error(answer?.error || 'the server did not answer with its id');
  return answer as SavedOpenComment;
};

export interface SaveOpenCommentArg {
  _for: CommentsFor;
  commentsId: number;
  /** Item id in the store until the save answers. */
  tempId: string;
  text: string;
  /** Reply: the comment it answers, and that comment's own side. */
  parent?: { id: number; side: OpenCommentSide };
}

export const saveOpenComment = createAsyncThunk<SavedOpenComment, SaveOpenCommentArg, { rejectValue: string }>(
  'openComments/save',
  async ({ commentsId, text, parent }, { rejectWithValue, getState }) => {
    try {
      const target = parent ? { parentId: parent.id, side: parent.side } : { pageId: commentsId };
      return await postOpenWrite('save', { ...target, text }, getState() as RootState, SAVE_TIMEOUT_MS);
    } catch (error) {
      return rejectWithValue(messageOf(error));
    }
  },
);

export interface SaveOpenEditArg {
  _for: CommentsFor;
  commentsId: number;
  /** Item id. */
  id: string;
  commentId: number;
  side: OpenCommentSide;
  /** The new text; `~` deletes the comment. */
  body: string;
  /** The text to go back to when the server refuses. */
  previousBody: string;
}

export const saveOpenEdit = createAsyncThunk<SavedOpenComment, SaveOpenEditArg, { rejectValue: string }>(
  'openComments/update',
  async ({ commentId, side, body }, { rejectWithValue, getState }) => {
    try {
      return await postOpenWrite('update', { id: commentId, side, text: body }, getState() as RootState, EDIT_TIMEOUT_MS);
    } catch (error) {
      return rejectWithValue(messageOf(error));
    }
  },
);

export interface RemoveDeletedArg {
  _for: CommentsFor;
  commentsId: number;
  /** Item id. */
  id: string;
  commentId: number;
  side: OpenCommentSide;
}

/** Deletes an already deleted comment again: the server takes it off its thread if no reply is left, else refuses. */
export const removeDeletedOpenComment = createAsyncThunk<void, RemoveDeletedArg, { rejectValue: string }>(
  'openComments/remove',
  async ({ commentId, side }, { rejectWithValue, getState }) => {
    try {
      const edit = { id: commentId, side, text: DELETED_COMMENT_BODY };
      const { removed } = await postOpenWrite('update', edit, getState() as RootState, EDIT_TIMEOUT_MS);
      if (!removed) throw new Error('it still has replies');
    } catch (error) {
      return rejectWithValue(messageOf(error));
    }
  },
);

export interface DeleteBarrenOpenArg {
  _for: CommentsFor;
  commentsId: number;
  /** Comment ids, of either side. */
  ids: number[];
}

/** Deletes the session user's own comments among these that have no replies; the others stay as they are. */
export const deleteBarrenOpen = createAsyncThunk<BarrenOpenAnswer, DeleteBarrenOpenArg, { rejectValue: string }>(
  'openComments/deleteBarren',
  async ({ ids }, { rejectWithValue, getState }) => {
    try {
      const { curToken, fetchRole } = (getState() as RootState).session;
      const body = { ids, curToken: curToken ?? null, mutateRole: fetchRole ?? null };
      const answer = (await postJson(commentsPath('/open/barren'), body, OPEN_COMMENTS_GROUP, undefined, EDIT_TIMEOUT_MS)) as
        Partial<BarrenOpenAnswer> & { error?: string };
      if (answer.error || !answer.removed) throw new Error(answer.error || 'the server did not say what it deleted');
      return { removed: answer.removed, hasReplies: answer.hasReplies ?? [], notFound: answer.notFound ?? [] };
    } catch (error) {
      return rejectWithValue(messageOf(error));
    }
  },
);
