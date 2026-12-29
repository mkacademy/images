/**
 * Modal `onEscapeKeyDown`: Escape closes the dialog only. Without it the key goes on to the window listeners,
 * which leave the page under it.
 */
export const closeDialogOnly = (event: KeyboardEvent): void => event.stopPropagation();

/** The same for a dialog Escape must not close either. */
export const keepDialogOpen = (event: KeyboardEvent): void => {
  event.stopPropagation();
  event.preventDefault();
};
