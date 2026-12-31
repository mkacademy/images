import React from 'react';
import { Button, Modal } from 'react-bootstrap';
import { closeDialogOnly } from '../../library/dialogEscape';
import { deleteSelectedOpenText } from '../../library/openComments';

interface DeleteSelectedDialogProps {
  /** How many selected open comments it asks about; null: closed. */
  count: number | null;
  onHide: () => void;
  onConfirm: () => void;
}

/** Asks before the selected open comments without replies are deleted. */
const DeleteSelectedDialog: React.FC<DeleteSelectedDialogProps> = ({ count, onHide, onConfirm }) => (
  <Modal show={count !== null} onHide={onHide} onEscapeKeyDown={closeDialogOnly} centered aria-labelledby="delete-selected-title">
    <Modal.Header closeButton>
      <Modal.Title id="delete-selected-title">Delete the selected comments?</Modal.Title>
    </Modal.Header>
    <Modal.Body>{deleteSelectedOpenText(count ?? 0)}</Modal.Body>
    <Modal.Footer>
      <Button variant="secondary" onClick={onHide}>Cancel</Button>
      <Button variant="danger" onClick={onConfirm}>Delete comments</Button>
    </Modal.Footer>
  </Modal>
);

export default DeleteSelectedDialog;
