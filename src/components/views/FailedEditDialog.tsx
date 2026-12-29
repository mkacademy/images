import React from 'react';
import { Button, Modal } from 'react-bootstrap';
import { useDispatch, useSelector } from 'react-redux';
import type { AppDispatch, RootState } from '../../store/types';
import { clearFailedEdit, restoreFailedEdit, type CommentsFor } from '../../store/slices/commentsSlice';
import { editOpenComment } from '../../store/thunks/comments';
import { isDeletedCommentBody } from '../../library/commentsVisibility';
import { keepDialogOpen } from '../../library/dialogEscape';
import * as styles from '../../styles/comments.module.css';

interface FailedEditDialogProps {
  _for: CommentsFor;
  commentsId: number;
}

/** An open comment's edit or delete was not saved: retry it, or discard it and show the comment as it was. */
const FailedEditDialog: React.FC<FailedEditDialogProps> = ({ _for, commentsId }) => {
  const dispatch = useDispatch<AppDispatch>();
  const failed = useSelector((state: RootState) => state.comments.failedEdit);
  if (!failed || failed._for !== _for || failed.commentsId !== commentsId) return null;

  const isDelete = isDeletedCommentBody(failed.body);
  const discard = () => dispatch(restoreFailedEdit());
  const retry = () => {
    dispatch(clearFailedEdit());
    dispatch(editOpenComment(_for, commentsId, failed.id, failed.body, failed.previousBody));
  };
  return (
    <Modal
      show
      onHide={discard}
      backdrop="static"
      onEscapeKeyDown={keepDialogOpen}
      centered
      aria-labelledby="failed-edit-title"
    >
      <Modal.Header>
        <Modal.Title id="failed-edit-title">
          {isDelete ? 'Your comment could not be deleted' : 'Your edit could not be saved'}
        </Modal.Title>
      </Modal.Header>
      <Modal.Body>
        <p>The server did not save it: {failed.reason}.</p>
        {isDelete ? (
          <p>Retry the delete, or keep the comment.</p>
        ) : (
          <>
            <p>Retry the save, or discard the edit and show the comment as it was before.</p>
            <textarea className={styles['failedCommentBody']} value={failed.body} readOnly rows={6} />
          </>
        )}
      </Modal.Body>
      <Modal.Footer>
        <Button variant="primary" onClick={retry}>Retry</Button>
        <Button variant="secondary" onClick={discard}>{isDelete ? 'Keep comment' : 'Discard edit'}</Button>
      </Modal.Footer>
    </Modal>
  );
};

export default FailedEditDialog;
