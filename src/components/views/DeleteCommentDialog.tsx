import React from 'react';
import { Button, Modal } from 'react-bootstrap';
import { closeDialogOnly } from '../../library/dialogEscape';

interface DeleteCommentDialogProps {
  show: boolean;
  onHide: () => void;
  onConfirm: () => void;
}

/** Asks before an open comment is deleted: it can't be taken back. */
const DeleteCommentDialog: React.FC<DeleteCommentDialogProps> = ({ show, onHide, onConfirm }) => (
  <Modal show={show} onHide={onHide} onEscapeKeyDown={closeDialogOnly} centered aria-labelledby="delete-comment-title">
    <Modal.Header closeButton>
      <Modal.Title id="delete-comment-title">Delete this comment?</Modal.Title>
    </Modal.Header>
    <Modal.Body>
      Its text is removed for everyone, its replies stay, and you can&apos;t take it back.
    </Modal.Body>
    <Modal.Footer>
      <Button variant="secondary" onClick={onHide}>Cancel</Button>
      <Button variant="danger" onClick={onConfirm}>Delete comment</Button>
    </Modal.Footer>
  </Modal>
);

export default DeleteCommentDialog;
