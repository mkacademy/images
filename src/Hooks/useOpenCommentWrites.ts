import React from 'react';
import { useDispatch, useSelector } from 'react-redux';
import type { AppDispatch, RootState } from '../store/types';
import { selectOpenCommentsFor, type CommentsFor } from '../store/slices/commentsSlice';
import { editOpenComment, writeOpenComment } from '../store/thunks/comments';
import { DELETED_COMMENT_BODY, isDeletedCommentBody } from '../library/commentsVisibility';
import { deleteBarrenOpen } from '../store/thunks/commentsRequests';
import {
  barrenOpenMessage,
  NO_OWN_OPEN_SELECTED,
  openCommentTextError,
  openReplyBlockedMessage,
  selectedOwnOpen,
} from '../library/openComments';

/** The box open under an open comment: one at a time in a section. */
export interface OpenCommentBoxState {
  id: string;
  mode: 'reply' | 'edit';
}

interface UseOpenCommentWritesParams {
  _for: CommentsFor;
  commentsId: number;
  showNotice: (notice: string) => void;
}

/** Writing, replying to, editing and deleting open comments. Coauthor comments are only written in studio. */
export const useOpenCommentWrites = ({ _for, commentsId, showNotice }: UseOpenCommentWritesParams) => {
  const dispatch = useDispatch<AppDispatch>();
  const authenticated = useSelector((state: RootState) => state.session.authenticated);
  const userid = useSelector((state: RootState) => state.session.userid);
  const fetchRole = useSelector((state: RootState) => state.session.fetchRole);
  const sessionIdentity = { authenticated, userid, mutateRole: fetchRole };
  const openComments = useSelector(React.useMemo(() => selectOpenCommentsFor(_for, commentsId), [_for, commentsId]));
  const [box, setBox] = React.useState<OpenCommentBoxState | null>(null);
  const [isConfirmingDelete, setIsConfirmingDelete] = React.useState(false);
  /** The new comment box is open. */
  const [isWriting, setIsWriting] = React.useState(false);
  /** Textarea of the open reply / edit box. */
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);

  const closeBox = React.useCallback(() => {
    setBox(null);
    setIsConfirmingDelete(false);
  }, []);

  React.useEffect(() => {
    closeBox();
    setIsWriting(false);
  }, [authenticated, _for, commentsId, closeBox]);

  const target = box ? openComments.find((c) => c.id === box.id) : undefined;
  // Its comment left the store (cleared, or its save failed).
  React.useEffect(() => {
    if (box && !target) closeBox();
  }, [box, target, closeBox]);

  const toggleBox = React.useCallback((id: string, mode: OpenCommentBoxState['mode']) => {
    setIsConfirmingDelete(false);
    setBox((prev) => (prev?.id === id && prev.mode === mode ? null : { id, mode }));
  }, []);
  const onToggleReply = React.useCallback((id: string) => toggleBox(id, 'reply'), [toggleBox]);
  const onToggleEdit = React.useCallback((id: string) => toggleBox(id, 'edit'), [toggleBox]);

  /** Says why a text can't be saved. */
  const refuses = React.useCallback((text: string): boolean => {
    const error = openCommentTextError(text);
    if (error) showNotice(error);
    return !!error;
  }, [showNotice]);

  /** Saves a new comment on the page. Answers whether it was sent: if not, the box stays. */
  const submitComment = React.useCallback((text: string): boolean => {
    if (!text.trim() || refuses(text)) return false;
    dispatch(writeOpenComment(_for, commentsId, text));
    return true;
  }, [dispatch, _for, commentsId, refuses]);

  /** Saves the reply typed. Answers the id of the comment it answers, or null when nothing was sent. */
  const submitReply = React.useCallback((): string | null => {
    const text = textareaRef.current?.value ?? '';
    if (box?.mode !== 'reply' || !text.trim() || openReplyBlockedMessage(target?.body) || refuses(text)) return null;
    dispatch(writeOpenComment(_for, commentsId, text, box.id));
    closeBox();
    return box.id;
  }, [dispatch, _for, commentsId, box, target?.body, refuses, closeBox]);

  const askDelete = React.useCallback(() => setIsConfirmingDelete(true), []);
  const cancelDelete = React.useCallback(() => setIsConfirmingDelete(false), []);

  const submitEdit = React.useCallback(() => {
    const text = (textareaRef.current?.value ?? '').trim();
    if (box?.mode !== 'edit' || !text) return;
    if (isDeletedCommentBody(text)) {
      askDelete();
      return;
    }
    if (refuses(text)) return;
    if (text !== target?.body) dispatch(editOpenComment(_for, commentsId, box.id, text));
    closeBox();
  }, [dispatch, _for, commentsId, box, target?.body, refuses, askDelete, closeBox]);

  const confirmDelete = React.useCallback(() => {
    if (box?.mode === 'edit') dispatch(editOpenComment(_for, commentsId, box.id, DELETED_COMMENT_BODY));
    closeBox();
  }, [dispatch, _for, commentsId, box, closeBox]);

  /** Heading's recycle button: the selected comments the dialog asks about, or null while it is closed. */
  const [deletingIds, setDeletingIds] = React.useState<number[] | null>(null);
  const askDeleteSelected = () => {
    const ids = selectedOwnOpen(openComments, sessionIdentity).map((c) => Number(c.commentId));
    if (ids.length === 0) showNotice(NO_OWN_OPEN_SELECTED);
    else setDeletingIds(ids);
  };
  const cancelDeleteSelected = () => setDeletingIds(null);
  const confirmDeleteSelected = () => {
    setDeletingIds(null);
    if (!deletingIds) return;
    dispatch(deleteBarrenOpen({ _for, commentsId, ids: deletingIds }))
      .unwrap()
      .then((answer) => showNotice(barrenOpenMessage(answer)))
      .catch((reason) => showNotice(`Your open comments could not be deleted: ${reason}`));
  };

  // A reply box that only says why it can't open (signed out, deleted comment) holds nothing typed.
  const holdsText = !!box && authenticated && (box.mode === 'edit' || !openReplyBlockedMessage(target?.body));

  return {
    box,
    /** Comment whose box would be lost if it left the screen. */
    typingId: holdsText ? box.id : null,
    textareaRef,
    closeBox,
    onToggleReply,
    onToggleEdit,
    submitReply,
    submitEdit,
    askDelete,
    cancelDelete,
    confirmDelete,
    isConfirmingDelete,
    askDeleteSelected,
    cancelDeleteSelected,
    confirmDeleteSelected,
    deletingCount: deletingIds?.length ?? null,
    isWriting,
    setIsWriting,
    submitComment,
  };
};
