import React from 'react';
import { Button, Modal } from 'react-bootstrap';
import { useDispatch, useSelector } from 'react-redux';
import type { AppDispatch, RootState } from '../../store/types';
import { closeFailedComment, type CommentsFor } from '../../store/slices/commentsSlice';
import { closeDialogOnly } from '../../library/dialogEscape';
import * as styles from '../../styles/comments.module.css';

interface FailedCommentDialogProps {
  _for: CommentsFor;
  commentsId: number;
}

/** The clipboard API does not exist on insecure origins: there the text box is selected and copied. */
const copyText = async (text: string, box: HTMLTextAreaElement | null): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (!box) return false;
    box.focus();
    box.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    }
  }
};

/** A new comment or reply was not saved: shows its text so it can be copied. Closing it removes the comment. */
const FailedCommentDialog: React.FC<FailedCommentDialogProps> = ({ _for, commentsId }) => {
  const dispatch = useDispatch<AppDispatch>();
  const failed = useSelector((state: RootState) => state.comments.failedComment);
  const [copy, setCopy] = React.useState<'copied' | 'blocked' | null>(null);
  const textRef = React.useRef<HTMLTextAreaElement>(null);
  React.useEffect(() => setCopy(null), [failed?.id]);

  if (!failed || failed._for !== _for || failed.commentsId !== commentsId) return null;
  return (
    <Modal
      show
      onHide={() => dispatch(closeFailedComment())}
      onEscapeKeyDown={closeDialogOnly}
      centered
      aria-labelledby="failed-comment-title"
    >
      <Modal.Header closeButton>
        <Modal.Title id="failed-comment-title">Your comment could not be saved</Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <p>The server did not save it ({failed.reason}). Copy it before closing, it will be removed.</p>
        <textarea ref={textRef} className={styles['failedCommentBody']} value={failed.body} readOnly rows={6} />
        {copy === 'blocked' && (
          <p role="status">Your browser blocked the copy. Select the text and copy it with Ctrl / Cmd + C.</p>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button
          variant="primary"
          onClick={() => void copyText(failed.body, textRef.current).then((done) => setCopy(done ? 'copied' : 'blocked'))}
        >
          {copy === 'copied' ? 'copied' : 'copy to clipboard'}
        </Button>
        <Button variant="secondary" onClick={() => dispatch(closeFailedComment())}>Close</Button>
      </Modal.Footer>
    </Modal>
  );
};

export default FailedCommentDialog;
