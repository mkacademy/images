import React from 'react';
import { FaExclamationCircle } from 'react-icons/fa';
import * as styles from '../../styles/comments.module.css';

/** Red alert under a comment, in place of its reply / edit box and the same size as its one-line messages. */
const CommentAlert: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className={`${styles['replyBox']} ${styles['replyAlert']}`} role="alert">
    <FaExclamationCircle className={styles['replyAlertIcon']} aria-hidden="true" />
    <p className={styles['replySavingMessage']}>{children}</p>
  </div>
);

export default CommentAlert;
