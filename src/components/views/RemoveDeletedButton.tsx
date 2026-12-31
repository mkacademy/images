import React from 'react';
import { useDispatch } from 'react-redux';
import type { AppDispatch } from '../../store/types';
import type { CommentsFor } from '../../store/slices/commentsSlice';
import { removeDeletedOpenComment } from '../../store/thunks/commentsRequests';
import type { CommentItem } from '../../types/comments';
import * as styles from '../../styles/comments.module.css';

const removeIcon = new URL('../../Images/commentRemoveDeleted.svg', import.meta.url).href;
const REMOVE_TITLE = 'Remove this deleted comment for good, if it has no replies left';

interface RemoveDeletedButtonProps {
  _for: CommentsFor;
  commentsId: number;
  comment: CommentItem;
  /** Says why it was not removed. */
  onNotice: (notice: string) => void;
}

/** Beside the author's name of your own deleted open comment. The server checks that no reply is left. */
const RemoveDeletedButton: React.FC<RemoveDeletedButtonProps> = ({ _for, commentsId, comment, onNotice }) => {
  const dispatch = useDispatch<AppDispatch>();
  const [isRemoving, setIsRemoving] = React.useState(false);
  const { side } = comment;
  if (!side || !(Number(comment.commentId) > 0)) return null;

  const remove = () => {
    setIsRemoving(true);
    dispatch(removeDeletedOpenComment({ _for, commentsId, id: comment.id, commentId: Number(comment.commentId), side }))
      .unwrap()
      .catch((reason) => onNotice(`The comment was not removed: ${reason}.`))
      .finally(() => setIsRemoving(false));
  };

  return (
    <button
      type="button"
      className={styles['removeDeletedButton']}
      title={REMOVE_TITLE}
      aria-label={REMOVE_TITLE}
      disabled={isRemoving}
      // The name and the row around it have their own clicks and keys.
      onClick={(e) => {
        e.stopPropagation();
        remove();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <img src={removeIcon} alt="" className={styles['deleteCommentIcon']} />
    </button>
  );
};

export default RemoveDeletedButton;
