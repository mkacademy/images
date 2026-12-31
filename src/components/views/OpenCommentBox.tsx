import React from 'react';
import CharacterCounter from './CharacterCounter';
import CommentAlert from './CommentAlert';
import { isDeletedCommentBody } from '../../library/commentsVisibility';
import { OPEN_COMMENT_MAX_LENGTH } from '../../library/openComments';
import * as styles from '../../styles/comments.module.css';

const deleteIcon = new URL('../../Images/delete.png', import.meta.url).href;
const DELETE_TITLE = 'Delete comment (shows as comment deleted if it has replies)';

interface OpenReplyBoxProps {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onCancel: () => void;
  onSubmit: () => void;
}

/** Reply box of an open comment: text only, with no eligibility check. */
export const OpenReplyBox: React.FC<OpenReplyBoxProps> = ({ textareaRef, onCancel, onSubmit }) => {
  const [isOver, setIsOver] = React.useState(false);
  return (
    <>
      <textarea ref={textareaRef} rows={3} placeholder="Write a reply..." className={styles['replyTextarea']} autoFocus />
      <CharacterCounter textareaRef={textareaRef} max={OPEN_COMMENT_MAX_LENGTH} onOverChange={setIsOver} />
      <div className={styles['replyActions']}>
        <button type="button" onClick={onCancel} className={styles['replyCancelButton']}>Cancel</button>
        <button type="button" onClick={onSubmit} disabled={isOver} className={styles['mainButton']}>Reply</button>
      </div>
    </>
  );
};

interface OpenEditBoxProps {
  body: string;
  isOwn: boolean;
  /** Admins can delete anyone's. */
  canDelete: boolean;
  isSaving: boolean;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onCancel: () => void;
  onSave: () => void;
  /** Deletes it, after a confirm toast. */
  onDelete: () => void;
}

/** Edit box of an open comment: its text for its author, the bin alone for an admin. */
export const OpenEditBox: React.FC<OpenEditBoxProps> = ({
  body, isOwn, canDelete, isSaving, textareaRef, onCancel, onSave, onDelete,
}) => {
  const [isOver, setIsOver] = React.useState(false);
  if (!isOwn && !canDelete) return <CommentAlert>You can only edit comments you posted.</CommentAlert>;
  if (isDeletedCommentBody(body)) return <CommentAlert>This comment was deleted.</CommentAlert>;
  if (isSaving) {
    return (
      <div className={styles['replyBox']}>
        <p className={styles['replySavingMessage']}>Saving comment... please wait</p>
      </div>
    );
  }
  // Its text would show as empty, and an Update would replace it.
  if (!body) return <CommentAlert>The text of this comment has not loaded yet. Rescan the section first.</CommentAlert>;
  return (
    <div className={styles['replyBox']}>
      {isOwn && (
        <>
          <textarea
            ref={textareaRef}
            rows={3}
            placeholder="Edit your comment..."
            className={styles['replyTextarea']}
            defaultValue={body}
            autoFocus
          />
          <CharacterCounter textareaRef={textareaRef} max={OPEN_COMMENT_MAX_LENGTH} onOverChange={setIsOver} />
        </>
      )}
      <div className={styles['replyActions']}>
        <button type="button" onClick={onCancel} className={styles['replyCancelButton']}>Cancel</button>
        {isOwn && <button type="button" onClick={onSave} disabled={isOver} className={styles['mainButton']}>Update</button>}
        <button
          type="button"
          onClick={onDelete}
          className={styles['deleteCommentButton']}
          title={DELETE_TITLE}
          aria-label={DELETE_TITLE}
        >
          <img src={deleteIcon} alt="" className={styles['deleteCommentIcon']} />
        </button>
      </div>
    </div>
  );
};
