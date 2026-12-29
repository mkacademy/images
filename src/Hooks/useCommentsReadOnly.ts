import React, { useRef, useMemo } from 'react';
import { useSelector, useDispatch, shallowEqual } from 'react-redux';
import type { AppDispatch, RootState } from '../store/types';
import {
  setCommentsSelected,
  toggleCommentsOpen,
  toggleSubmitHeading,
  selectCommentsFor,
  selectOpenCommentsFor,
  selectIsCommentsOpen,
  selectCommentsKind,
  selectIsCommentsReading,
  selectShouldShowSubmitHeading,
  type CommentsFor,
} from '../store/slices/commentsSlice';
import { clearComments, fetchCommentReplies, fetchOpenCommentReplies, fetchRootComments, switchCommentsKind } from '../store/thunks/comments';
import type { CommentItem } from '../types/comments';
import { nextCommentsKind, showsCoauthor, showsOpen } from '../library/commentsKind';
import {
  getCommentDepth,
  buildDisplayItems as buildDisplayItemsUtil,
  getDescendantIds,
} from '../library/commentsDisplay';
import { effectiveCommentsReadMode, isPrivateCommentsRead } from '../library/commentsReadMode';
import { isOpenComment, ownOpenCommentsWithParents } from '../library/openComments';

export interface UseCommentsReadOnlyParams {
  commentsId: number;
  headingCommentCount?: string;
  _for: CommentsFor;
  /** Open comment with a reply or edit box under it: nothing hides it meanwhile, its text would be lost. */
  typingId: string | null;
  showNotice: (notice: string) => void;
}

const NO_COMMENTS: CommentItem[] = [];

const defaultHeadingCommentCount = (count: number) => `${count} comments`;

// Spacing between depth tiers when flattening nested replies.
// With MAX_DEPTH = 3, tier boundaries are at depths 3, 6, 9, 12, ...
const MAX_DEPTH = 3;

const CLOSE_BOX_BEFORE_SWITCH_NOTICE = 'Close the open reply or edit box first: this would hide it';
const CLOSE_BOX_BEFORE_COLLAPSE_NOTICE = 'Close the open reply or edit box first: collapsing would hide it';
const CLOSE_BOX_BEFORE_CLEAR_NOTICE = 'Close the open reply or edit box first: clearing would remove it';

/** How long a clicked "show more replies" reads "loading... please wait". */
const SHOW_MORE_REPLIES_LOADING_MS = 2000;

export const useCommentsReadOnly = ({
  commentsId,
  headingCommentCount,
  _for,
  typingId,
  showNotice,
}: UseCommentsReadOnlyParams) => {
  const dispatch = useDispatch<AppDispatch>();
  const commentsSelector = useMemo(
    () => selectCommentsFor(_for, commentsId),
    [_for, commentsId]
  );
  const loadedComments = useSelector(commentsSelector, shallowEqual);
  /** Which comments the section shows (heading's first icon). */
  const kind = useSelector(useMemo(() => selectCommentsKind(_for, commentsId), [_for, commentsId]));
  const isReading = useSelector(useMemo(() => selectIsCommentsReading(_for, commentsId), [_for, commentsId]));
  const comments = showsCoauthor(kind) ? loadedComments : NO_COMMENTS;
  const openSelector = useMemo(
    () => selectOpenCommentsFor(_for, commentsId),
    [_for, commentsId]
  );
  const loadedOpenComments = useSelector(openSelector);
  const authenticated = useSelector((state: RootState) => state.session.authenticated);
  const userid = useSelector((state: RootState) => state.session.userid);
  const mutateRole = useSelector((state: RootState) => state.session.fetchRole);
  const isMineOnly = useSelector((state: RootState) =>
    isPrivateCommentsRead(effectiveCommentsReadMode(state, _for, commentsId)));
  /** Comments non coauthors can reply to, shown after the coauthor ones; "only mine" keeps yours and the ones above them. */
  const openComments = useMemo(
    () => (!showsOpen(kind) ? NO_COMMENTS : isMineOnly
      ? ownOpenCommentsWithParents(loadedOpenComments, { authenticated, userid, mutateRole })
      : loadedOpenComments),
    [kind, loadedOpenComments, isMineOnly, authenticated, userid, mutateRole]
  );
  /** Both kinds, for what works on either (their ids never clash). */
  const allComments = useMemo(() => [...comments, ...openComments], [comments, openComments]);

  const isOpenSelector = useMemo(
    () => selectIsCommentsOpen(_for, commentsId),
    [_for, commentsId]
  );

  const isOpen: boolean | undefined = useSelector(isOpenSelector);

  const shouldShowSubmitHeadingSelector = useMemo(
    () => selectShouldShowSubmitHeading(_for, commentsId),
    [_for, commentsId]
  );
  const shouldShowSubmitHeading = useSelector(shouldShowSubmitHeadingSelector);

  const [isSubmitHeadingLoading, setIsSubmitHeadingLoading] =
    React.useState(false);
  const submitHeadingLoadingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const clearSubmitHeadingLoadingTimer = React.useCallback(() => {
    if (submitHeadingLoadingTimerRef.current) {
      clearTimeout(submitHeadingLoadingTimerRef.current);
      submitHeadingLoadingTimerRef.current = null;
    }
  }, []);

  React.useEffect(() => clearSubmitHeadingLoadingTimer, [
    clearSubmitHeadingLoadingTimer,
  ]);

  const countLabel =
    headingCommentCount ?? defaultHeadingCommentCount(allComments.length);
  const headingLabel = isOpen ? countLabel : 'click here to view comments';

  /** Why part of the last read is missing. */
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const readRootComments = React.useCallback(() => {
    setLoadError(null);
    void dispatch(fetchRootComments(_for, commentsId)).then((error) => setLoadError(error ?? null));
  }, [dispatch, _for, commentsId]);

  const handleToggleComments = React.useCallback(() => {
    dispatch(toggleCommentsOpen({ _for, commentsId }));
    if (isOpen === undefined) readRootComments();
  }, [_for, commentsId, isOpen, dispatch, readRootComments]);

  /** Heading's first icon. */
  const handleCycleKind = React.useCallback(() => {
    const next = nextCommentsKind(kind);
    if (typingId && !showsOpen(next)) {
      showNotice(CLOSE_BOX_BEFORE_SWITCH_NOTICE);
      return;
    }
    setLoadError(null);
    void dispatch(switchCommentsKind(_for, commentsId, next)).then((error) => setLoadError(error ?? null));
  }, [dispatch, _for, commentsId, kind, typingId, showNotice]);

  const handleToggleSubmitHeading = React.useCallback(() => {
    // When the user clicks to hide the submit heading, the store may quickly
    // switch it back to `true` once async data arrives. To prevent flicker,
    // keep it visible for 2 seconds and show a loading placeholder.
    if (shouldShowSubmitHeading) {
      clearSubmitHeadingLoadingTimer();
      setIsSubmitHeadingLoading(true);
      submitHeadingLoadingTimerRef.current = setTimeout(() => {
        setIsSubmitHeadingLoading(false);
        submitHeadingLoadingTimerRef.current = null;
      }, 2000);
      readRootComments();
    } else {
      // If it's currently hidden, allow the toggle to take effect immediately.
      clearSubmitHeadingLoadingTimer();
      setIsSubmitHeadingLoading(false);
    }

    dispatch(toggleSubmitHeading({ _for, commentsId }));
  }, [
    dispatch,
    _for,
    commentsId,
    shouldShowSubmitHeading,
    clearSubmitHeadingLoadingTimer,
    readRootComments,
  ]);

  const [expandedMoreReplies, setExpandedMoreReplies] = React.useState<
    Set<CommentItem['id']>
  >(new Set());
  /** Comments whose replies are all hidden (heading's collapse icon or the author's name). */
  const [collapsedReplies, setCollapsedReplies] = React.useState<
    Set<CommentItem['id']>
  >(new Set());
  /** Comment whose "show more replies" was just clicked; the section's other ones hide meanwhile. */
  const [loadingRepliesId, setLoadingRepliesId] = React.useState<string | null>(null);
  const loadingRepliesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearLoadingReplies = React.useCallback(() => {
    if (loadingRepliesTimerRef.current) clearTimeout(loadingRepliesTimerRef.current);
    loadingRepliesTimerRef.current = null;
    setLoadingRepliesId(null);
  }, []);
  React.useEffect(() => clearLoadingReplies, [clearLoadingReplies]);

  /** Heading's x badge: drops every comment of this content from the store. */
  const handleClearComments = React.useCallback(() => {
    if (typingId) {
      showNotice(CLOSE_BOX_BEFORE_CLEAR_NOTICE);
      return;
    }
    setExpandedMoreReplies(new Set());
    setCollapsedReplies(new Set());
    clearLoadingReplies();
    setLoadError(null);
    dispatch(clearComments(_for, commentsId));
  }, [dispatch, _for, commentsId, clearLoadingReplies, typingId, showNotice]);

  const byId = React.useMemo(
    () =>
      new Map<CommentItem['id'], CommentItem>(
        allComments.map((c) => [String(c.id), c])
      ),
    [allComments]
  );
  const getDepth = React.useCallback(
    (c: CommentItem) => getCommentDepth(c, byId),
    [byId]
  );

  const displayItems = React.useMemo(
    () => [comments, openComments].flatMap((list) =>
      buildDisplayItemsUtil(
        list,
        getDepth,
        expandedMoreReplies,
        MAX_DEPTH,
        collapsedReplies
      )),
    [comments, openComments, getDepth, expandedMoreReplies, collapsedReplies]
  );

  const onToggleSelected = React.useCallback(
    (id: string, selected: boolean) => {
      dispatch(setCommentsSelected({ _for, commentsId, ids: [id], selected }));
    },
    [dispatch, _for, commentsId]
  );

  /** "show collapsed replies": shows this comment's replies already in the store (no fetch). */
  const onShowCollapsedReplies = React.useCallback((id: string) => {
    setCollapsedReplies((prev) => new Set([...prev].filter((collapsedId) => collapsedId !== id)));
    setExpandedMoreReplies((prev) => new Set(prev).add(id));
  }, []);

  /** "show more replies" (the server has replies no read brought): fetches them at once. It stays selected. */
  const onShowMoreReplies = React.useCallback(
    (comment: CommentItem) => {
      if (loadingRepliesTimerRef.current) return;
      setLoadingRepliesId(String(comment.id));
      loadingRepliesTimerRef.current = setTimeout(clearLoadingReplies, SHOW_MORE_REPLIES_LOADING_MS);
      onShowCollapsedReplies(String(comment.id));
      void dispatch(isOpenComment(comment)
        ? fetchOpenCommentReplies(_for, commentsId, comment.id)
        : fetchCommentReplies(_for, commentsId, comment)).then((error) => setLoadError(error ?? null));
    },
    [dispatch, _for, commentsId, onShowCollapsedReplies, clearLoadingReplies]
  );

  /** Hides every reply under these comments. */
  const collapseReplies = React.useCallback(
    (ids: string[]) => {
      const hidden = getDescendantIds(allComments, ids);
      if (typingId && hidden.has(typingId)) {
        showNotice(CLOSE_BOX_BEFORE_COLLAPSE_NOTICE);
        return;
      }
      const replied = new Set(allComments.map((c) => String(c.parentId ?? '')));
      setExpandedMoreReplies((prev) => new Set([...prev].filter((id) => !ids.includes(id) && !hidden.has(id))));
      setCollapsedReplies((prev) => new Set([...prev, ...ids.filter((id) => replied.has(id))]));
    },
    [allComments, typingId, showNotice]
  );

  /** A reply was just written to `parentId`: opens what would hide it (its collapsed parent, the depth tiers above). */
  const revealReplies = React.useCallback((parentId: string) => {
    const tiers: string[] = [];
    for (let c = byId.get(parentId); c; c = c.parentId ? byId.get(String(c.parentId)) : undefined) {
      const depth = getDepth(c);
      if (depth > 0 && depth % MAX_DEPTH === 0) tiers.push(String(c.id));
    }
    setCollapsedReplies((prev) => new Set([...prev].filter((id) => id !== parentId)));
    setExpandedMoreReplies((prev) => new Set([...prev, ...tiers]));
  }, [byId, getDepth]);

  /** Author name of a comment whose replies were opened: collapses them. */
  const toggleDepthReplies = React.useCallback(
    (commentId: CommentItem['id']) => collapseReplies([String(commentId)]),
    [collapseReplies]
  );

  /** Highlighted comments with replies in the store. */
  const selectedWithReplies = React.useCallback((): string[] => {
    const replied = new Set(allComments.map((c) => String(c.parentId ?? '')));
    return allComments.filter((c) => c.hasMoreReplies).map((c) => String(c.id)).filter((id) => replied.has(id));
  }, [allComments]);

  /** Heading's collapse icon: hides every reply under the highlighted comments. Returns how many had replies. */
  const handleCollapseReplies = React.useCallback((): number => {
    const ids = selectedWithReplies();
    if (ids.length > 0) collapseReplies(ids);
    return ids.length;
  }, [selectedWithReplies, collapseReplies]);

  /** Heading's uncollapse icon: shows every loaded reply under the highlighted comments, at any depth (no fetch). Returns how many had replies. */
  const handleUncollapseReplies = React.useCallback((): number => {
    const ids = selectedWithReplies();
    if (ids.length === 0) return 0;
    const opened = new Set([...ids, ...getDescendantIds(allComments, ids)]);
    const replied = new Set(allComments.map((c) => String(c.parentId ?? '')));
    setCollapsedReplies((prev) => new Set([...prev].filter((id) => !opened.has(id))));
    setExpandedMoreReplies((prev) => new Set([...prev, ...[...opened].filter((id) => replied.has(id))]));
    return ids.length;
  }, [selectedWithReplies, allComments]);

  return {
    isOpen,
    countLabel,
    headingLabel,
    shouldShowSubmitHeading,
    isSubmitHeadingLoading,
    loadError,
    comments,
    openComments,
    /** Loaded, shown or not: what × clears. */
    loadedCount: loadedComments.length + loadedOpenComments.length,
    kind,
    isReading,
    handleCycleKind,
    displayItems,
    expandedMoreReplies,
    handleToggleComments,
    handleClearComments,
    handleToggleSubmitHeading,
    onToggleSelected,
    onShowMoreReplies,
    onShowCollapsedReplies,
    loadingRepliesId,
    handleCollapseReplies,
    handleUncollapseReplies,
    toggleDepthReplies,
    revealReplies,
  };
};
