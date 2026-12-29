import type { AppDispatch, RootState } from '../types';
import { parseCommentId, type CommentItem } from '../../types/comments';
import {
  getLatestChildCommentSelection,
  getLatestRootCommentSelection,
} from '../../library/commentsMiddlewareUtils';
import {
  getFiltersInstructionsTreePayload,
  getSiftersDashboardsTreePayload,
  getSiftersDashboardsTreeReplyPayload,
  getSiftersFiltersTreePayload,
  getSiftersFiltersTreeReplyPayload,
  getSiftersHighersiftersTreePayload,
  getSiftersHighersiftersTreeReplyPayload,
  getSiftersInstructionsTreePayload,
  type CommentsTreePayloadResult,
  type CommentsTreeReplyArgs,
  type CommentsTreeRootArgs,
} from '../../library/commentsTreePayloads';
import {
  commentReadSessionFields,
  commentsReadKey,
  effectiveCommentsReadMode,
  isPrivateCommentsRead,
} from '../../library/commentsReadMode';
import { commentBodyPathFor, type CommentsBodyPath } from '../../library/comments-api-body';
import { commentsKindOf, missingKind, showsCoauthor, showsOpen, type CommentsKind } from '../../library/commentsKind';
import { OPEN_BODIES_BATCH, OPEN_COMMENTS_TAKE, openCommentId } from '../../library/openComments';
import { incrementID } from '../../utils';
import {
  addOpenComment,
  clearContentComments,
  countCommentsBodyFetch,
  receiveOpenComments,
  setCommentsKind,
  updateOpenComment,
  type CommentsFor,
} from '../slices/commentsSlice';
import {
  fetchCommentsBody,
  fetchCommentsTree,
  fetchOpenBodies,
  fetchOpenReplies,
  saveOpenComment,
  saveOpenEdit,
  type CommentsBodyFetchSource,
  type FetchCommentsTreeArg,
} from './commentsRequests';

type AppThunk<R> = (dispatch: AppDispatch, getState: () => RootState) => R;

/** Wait before each queue of comment body requests (the heading shows loading.gif meanwhile). */
export const COMMENTS_FETCH_DELAY_MS = 2000;

const sectionComments = (state: RootState, _for: CommentsFor, commentsId: number): CommentItem[] =>
  state.comments[_for]?.[commentsId]?.comments ?? [];

const openCommentsOf = (state: RootState, _for: CommentsFor, commentsId: number): CommentItem[] =>
  state.comments[_for]?.[commentsId]?.open?.comments ?? [];

/** The section's last read under that parent was this one (see commentsReadKey). */
const hasRead = (state: RootState, _for: CommentsFor, commentsId: number, readKey: string): boolean =>
  !!state.comments[_for]?.[commentsId]?.readKeys?.includes(readKey);

const hasBody = (comment: CommentItem) => typeof comment.body === 'string' && comment.body.length > 0;

const openSkeletons = (state: RootState, _for: CommentsFor, commentsId: number): CommentItem[] =>
  openCommentsOf(state, _for, commentsId).filter((c) => !hasBody(c));

/** A section's queue of body fetches in flight; `stop` ends it at once, with the request it is on. */
interface BodyQueue {
  _for: CommentsFor;
  commentsId: number;
  stop: () => void;
}
const bodyQueues = new Set<BodyQueue>();

/** Section cleared: its queues stop and the heading's loader goes away right away. */
const stopBodyQueues = (_for: CommentsFor, commentsId: number): void => {
  [...bodyQueues].forEach((queue) => {
    if (queue._for === _for && queue.commentsId === commentsId) queue.stop();
  });
};

/** The screen a comments fetch belongs to: its bodies are only fetched while the user stays on it. */
const currentScreen = (): string => window.location.pathname;

/**
 * Body fetches for `comments`, one comment per request and one request at a time: the warehouse only
 * returns a full image / zip payload (not just its mime type) when take is 1. Each comment is read under
 * the read mode the section has when the queue starts (effectiveCommentsReadMode; the heading's read mode
 * icon is frozen meanwhile). The queue waits COMMENTS_FETCH_DELAY_MS once; a failed request does not stop
 * the rest. Clearing the section stops the queue at once (clearComments); leaving `screen` stops it after
 * the request it is on. Collapsing the section does not. Open comments (`open`) go first, 100 per request.
 * Returns how many comments were queued.
 */
const fetchBodies = (
  _for: CommentsFor,
  commentsId: number,
  comments: CommentItem[],
  source: CommentsBodyFetchSource,
  screen: string = currentScreen(),
  open: CommentItem[] = [],
): AppThunk<number> => (dispatch, getState) => {
  if (screen !== currentScreen()) return 0;
  const queue = new Map<string, { path: CommentsBodyPath; userId: number; commentId: number }>();
  for (const { id, userRole, contentType, userId, commentId } of comments) {
    if (!userRole
      || !contentType
      || typeof userId !== 'number'
      || typeof commentId !== 'number'
      || userId === commentId
      || commentId < 1
      || userId < 1) continue;
    queue.set(String(id), { path: commentBodyPathFor(userRole, contentType), userId, commentId });
  }
  // One still being saved has no id on the server yet.
  const openIds = open.filter((c) => Number(c.commentId) > 0).map((c) => c.id);
  if (queue.size === 0 && openIds.length === 0) return 0;

  const readMode = effectiveCommentsReadMode(getState(), _for, commentsId);
  let stopped = false;
  let request: { abort?: () => void } | null = null;
  const end = () => {
    if (stopped) return;
    stopped = true;
    bodyQueues.delete(running);
    dispatch(countCommentsBodyFetch({ _for, commentsId, source, step: -1 }));
  };
  const running: BodyQueue = {
    _for,
    commentsId,
    stop: () => {
      end();
      request?.abort?.();
    },
  };

  const fetchOneByOne = async () => {
    // The heading's loader spins for the whole queue, not per request.
    bodyQueues.add(running);
    dispatch(countCommentsBodyFetch({ _for, commentsId, source, step: 1 }));
    try {
      await new Promise((resolve) => { setTimeout(resolve, COMMENTS_FETCH_DELAY_MS); });
      for (let from = 0; from < openIds.length; from += OPEN_BODIES_BATCH) {
        if (stopped || screen !== currentScreen()) break;
        const wanted = new Set(openIds.slice(from, from + OPEN_BODIES_BATCH));
        // Gone meanwhile, or loaded by another queue: not asked for.
        const batch = openCommentsOf(getState(), _for, commentsId)
          .filter((c) => wanted.has(c.id) && (source === 'selected' || !c.body));
        if (batch.length === 0) continue;
        const idsOf = (side: CommentItem['side']) => batch.filter((c) => c.side === side).map((c) => Number(c.commentId));
        const sent = dispatch(fetchOpenBodies({ _for, commentsId, higher: idsOf('higher'), lower: idsOf('lower') }));
        request = sent;
        await sent;
      }
      for (const [id, { path, userId, commentId }] of queue) {
        if (stopped || screen !== currentScreen()) break;
        const state = getState();
        if (!sectionComments(state, _for, commentsId).some((c) => String(c.id) === id)) continue;
        const sent = dispatch(fetchCommentsBody({
          _for,
          commentsId,
          path,
          payload: {
            args: {
              take: 1,
              skip: 0,
              parentIds: [userId],
              childIds: [commentId],
              isPrivateView: isPrivateCommentsRead(readMode),
            },
            ...commentReadSessionFields(state.session, readMode),
          },
        }));
        request = sent;
        await sent;
      }
    } finally {
      end();
    }
  };
  void fetchOneByOne();
  return queue.size + openIds.length;
};

/** Heading's x badge: drops the section's comments and stops the body fetches still queued for them. */
export const clearComments = (_for: CommentsFor, commentsId: number): AppThunk<void> => (dispatch) => {
  stopBodyQueues(_for, commentsId);
  dispatch(clearContentComments({ _for, commentsId }));
};

/** A tree's skeletons, then the bodies of those not loaded yet (loaded ones keep theirs). Answers why a part is missing. */
const fetchTreeThenBodies = (arg: FetchCommentsTreeArg): AppThunk<Promise<string | undefined>> => async (dispatch, getState) => {
  const { _for, commentsId } = arg;
  const kind = arg.payload.kind as CommentsKind | undefined;
  const screen = currentScreen();
  const result = await dispatch(fetchCommentsTree(arg));
  if (!fetchCommentsTree.fulfilled.match(result)) return `Comments could not be loaded: ${result.payload ?? 'unknown error'}`;
  const { comments, open, error } = result.payload;
  const fetchedIds = new Set(comments.map((c) => String(c.id)));
  const skeletons = sectionComments(getState(), _for, commentsId)
    .filter((c) => fetchedIds.has(String(c.id)) && !hasBody(c));
  dispatch(fetchBodies(_for, commentsId, skeletons, 'auto', screen,
    kind && showsOpen(kind) ? openSkeletons(getState(), _for, commentsId) : []));
  if (error) return `Coauthor comments could not be loaded: ${error}`;
  return open?.error && `Some comments could not be loaded: ${open.error}`;
};

/** Root comments tree of each area: one request covers bosses, minions and underbosses. */
const ROOT_TREE_BY_FOR: Record<CommentsFor, (args: CommentsTreeRootArgs) => CommentsTreePayloadResult> = {
  tutorial: getSiftersFiltersTreePayload,
  course: getSiftersHighersiftersTreePayload,
  quiz: getSiftersDashboardsTreePayload,
};

/** The section's root comments, of the kind it shows unless told: the first ones, or the next ones once some are loaded. */
export const fetchRootComments = (_for: CommentsFor, commentsId: number, wanted?: CommentsKind): AppThunk<Promise<string | undefined>> =>
  async (dispatch, getState) => {
    const state = getState();
    const kind = wanted ?? commentsKindOf(state.comments[_for]?.[commentsId]);
    const readMode = effectiveCommentsReadMode(state, _for, commentsId);
    const readKey = commentsReadKey(state.session, readMode, 'root');
    const { path, payload } = ROOT_TREE_BY_FOR[_for]({
      getState,
      commentsId,
      parentIDs: state.comments[_for]?.[commentsId]?.parentIDs ?? [],
      // Only newer comments once this reader has read the section; the first read takes them all.
      latestRootCommentItems: hasRead(state, _for, commentsId, readKey)
        ? getLatestRootCommentSelection({
          entryComments: sectionComments(state, _for, commentsId),
          rootParentCommentId: commentsId,
        })
        : {},
      readMode,
    });
    const open = { pageId: commentsId, skip: state.comments[_for]?.[commentsId]?.open?.skip ?? 0, take: OPEN_COMMENTS_TAKE };
    return dispatch(fetchTreeThenBodies({
      _for,
      commentsId,
      path,
      payload: { ...payload, kind, ...(showsOpen(kind) ? { open } : {}) },
      // Open comments alone say nothing about the coauthor ones: these stay unread.
      ...(showsCoauthor(kind) ? { readKey } : {}),
    }));
  };

/** Heading's first icon: shows `kind`, and reads what it shows the first time. */
export const switchCommentsKind = (
  _for: CommentsFor,
  commentsId: number,
  kind: CommentsKind,
): AppThunk<Promise<string | undefined>> => async (dispatch, getState) => {
  const missing = missingKind(getState().comments[_for]?.[commentsId], kind);
  dispatch(setCommentsKind({ _for, commentsId, kind }));
  return missing && dispatch(fetchRootComments(_for, commentsId, missing));
};

/** Reply tree under a comment, by that comment's content type. */
const REPLY_TREE_BY_TYPE: Record<
  CommentItem['contentType'],
  (_for: CommentsFor) => (args: CommentsTreeReplyArgs) => CommentsTreePayloadResult
> = {
  message: (_for) => (_for === 'tutorial' ? getFiltersInstructionsTreePayload : getSiftersInstructionsTreePayload),
  tutorial: () => getSiftersFiltersTreeReplyPayload,
  course: () => getSiftersHighersiftersTreeReplyPayload,
  quiz: () => getSiftersDashboardsTreeReplyPayload,
};

/** The replies of one comment, unless the store already has them all (they only need showing). */
export const fetchCommentReplies = (
  _for: CommentsFor,
  commentsId: number,
  comment: CommentItem,
): AppThunk<Promise<string | undefined>> => async (dispatch, getState) => {
  const state = getState();
  const parentIDs = state.comments[_for]?.[commentsId]?.parentIDs ?? [];
  const buildReplyTree = REPLY_TREE_BY_TYPE[comment.contentType]?.(_for);
  if (parentIDs.length === 0 || !buildReplyTree) return undefined;
  const id = String(comment.id);
  if (!comment.moreReplies && sectionComments(state, _for, commentsId).some((c) => c.parentId === id)) return undefined;
  const { commentId, userId } = parseCommentId(id);
  const readMode = effectiveCommentsReadMode(state, _for, commentsId);
  const readKey = commentsReadKey(state.session, readMode, id);
  const { path, payload } = buildReplyTree({
    getState,
    commentId,
    parentIDs,
    latestChildrenCommentItems: hasRead(state, _for, commentsId, readKey)
      ? getLatestChildCommentSelection({
        entryComments: sectionComments(state, _for, commentsId),
        parentIdComposite: id,
      })
      : {},
    readMode,
  });
  return dispatch(fetchTreeThenBodies({ _for, commentsId, userId, path, payload, readKey }));
};

/** The next replies to an open comment, and theirs. */
export const fetchOpenCommentReplies = (
  _for: CommentsFor,
  commentsId: number,
  id: string,
): AppThunk<Promise<string | undefined>> => async (dispatch, getState) => {
  const target = openCommentsOf(getState(), _for, commentsId).find((c) => c.id === id);
  if (!target?.side) return undefined;
  const screen = currentScreen();
  const skip = target.replySkip ?? 0;
  const result = await dispatch(fetchOpenReplies({ parentId: Number(target.commentId), side: target.side, skip }));
  if (!fetchOpenReplies.fulfilled.match(result)) return `The replies could not be loaded: ${result.payload ?? 'unknown error'}`;
  // Cleared meanwhile: nothing to hang them on.
  if (!openCommentsOf(getState(), _for, commentsId).some((c) => c.id === id)) return undefined;
  dispatch(receiveOpenComments({ _for, commentsId, parentId: id, skip, ...result.payload }));
  dispatch(fetchBodies(_for, commentsId, [], 'auto', screen, openSkeletons(getState(), _for, commentsId)));
  return result.payload.error && `Some replies could not be loaded: ${result.payload.error}`;
};

/** Heading refresh: the selected comments' bodies again, skeleton or not. */
export const refreshSelectedBodies = (_for: CommentsFor, commentsId: number): AppThunk<number> =>
  (dispatch, getState) => dispatch(fetchBodies(
    _for, commentsId, sectionComments(getState(), _for, commentsId).filter((c) => c.hasMoreReplies), 'selected',
    undefined, openCommentsOf(getState(), _for, commentsId).filter((c) => c.hasMoreReplies)));

/** Heading rescan: the bodies of the skeletons shown. Returns how many it queued. */
export const rescanSkeletons = (_for: CommentsFor, commentsId: number): AppThunk<number> =>
  (dispatch, getState) => {
    const kind = commentsKindOf(getState().comments[_for]?.[commentsId]);
    return dispatch(fetchBodies(
      _for, commentsId, showsCoauthor(kind) ? sectionComments(getState(), _for, commentsId).filter((c) => !hasBody(c)) : [], 'rescan',
      undefined, showsOpen(kind) ? openSkeletons(getState(), _for, commentsId) : []));
  };

/** Saves a new open comment on the page, or in reply to the open comment `parentId`. It shows at once. */
export const writeOpenComment = (_for: CommentsFor, commentsId: number, text: string, parentId?: string): AppThunk<void> =>
  (dispatch, getState) => {
    const state = getState();
    const { userid, username, fetchRole } = state.session;
    const body = text.trim();
    const parent = parentId ? openCommentsOf(state, _for, commentsId).find((c) => c.id === parentId) : undefined;
    if (!body || userid === undefined || (parentId && !(parent?.side && Number(parent.commentId) > 0))) return;
    const tempId = incrementID();
    dispatch(addOpenComment({ _for, commentsId, tempId, parentId, body, userId: userid, authorName: username ?? 'Unknown', role: fetchRole }));
    void dispatch(saveOpenComment({
      _for,
      commentsId,
      tempId: openCommentId(tempId),
      text: body,
      ...(parent?.side ? { parent: { id: Number(parent.commentId), side: parent.side } } : {}),
    }));
  };

/** Saves an open comment's new text; `~` deletes it. A retry passes the text from before the first try. */
export const editOpenComment = (_for: CommentsFor, commentsId: number, id: string, text: string, previousBody?: string): AppThunk<void> =>
  (dispatch, getState) => {
    const target = openCommentsOf(getState(), _for, commentsId).find((c) => c.id === id);
    const body = text.trim();
    if (!body || !target?.side || !(Number(target.commentId) > 0)) return;
    const { side, commentId, body: current } = target;
    dispatch(updateOpenComment({ _for, commentsId, id, body }));
    void dispatch(saveOpenEdit({ _for, commentsId, id, commentId: Number(commentId), side, body, previousBody: previousBody ?? current }));
  };
