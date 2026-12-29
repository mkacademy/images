import { createAsyncThunk } from '@reduxjs/toolkit';
import { jsonHeaders } from '../../library/ThunksUtils';
import { timeout } from '../../utils';
import { commentsPath, type CommentsTreePath, type CommentsTreePayload } from '../../library/comments-api-trees';
import { commentsbodyPath, type CommentsBodyPath, type CommentbodyArgs } from '../../library/comments-api-body';
import type { CommentItem, OpenCommentSide } from '../../types/comments';
import { OPEN_COMMENTS_TAKE, toOpenAnswer, toOpenItems, type OpenCommentsAnswer } from '../../library/openComments';
import type { CommentsFor } from '../slices/commentsSlice';

async function postJson(url: string, body: unknown, group: string, signal?: AbortSignal): Promise<unknown> {
  const controller = new AbortController();
  signal?.addEventListener('abort', () => controller.abort());
  const timeoutId = setTimeout(() => controller.abort(), timeout);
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

/** Group of open comments; their routes take no token. */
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
