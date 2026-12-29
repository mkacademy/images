import React from 'react';
import * as styles from '../../styles/comments.module.css';

interface OpenCommentFormProps {
  onCancel: () => void;
  onSubmit: (text: string) => void;
}

/** New comment box: open comments only, text only (coauthor comments are written in studio). */
const OpenCommentForm: React.FC<OpenCommentFormProps> = ({ onCancel, onSubmit }) => {
  const textareaRef = React.useRef<HTMLTextAreaElement>(null);
  return (
    <form
      className={styles['content']}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(textareaRef.current?.value ?? '');
      }}
    >
      <textarea
        ref={textareaRef}
        rows={6}
        className={styles['commentTextarea']}
        placeholder="Type your comment"
        aria-label="Type your comment"
        required
        autoFocus
      />
      <p className={styles['commentFormCaption']}>non coauthors can reply to this comment</p>
      <div className={styles['commentFormSubmitRow']}>
        <button type="button" onClick={onCancel} className={styles['replyCancelButton']}>Cancel</button>
        <button type="submit" className={styles['mainButton']}>Submit</button>
      </div>
    </form>
  );
};

export default OpenCommentForm;
