import React from 'react';
import { useTextLength } from '../../Hooks/useTextLength';
import * as styles from '../../styles/comments.module.css';

interface CharacterCounterProps {
  /** The textarea it counts, mounted together with it. */
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  max: number;
  /** Told when the text goes over the limit and back under it: the box disables its save button. */
  onOverChange: (isOver: boolean) => void;
}

const count = (n: number): string => n.toLocaleString('en-US');

/** "120 / 3,000 · 2,880 left" under a comment box, red once over. */
const CharacterCounter: React.FC<CharacterCounterProps> = ({ textareaRef, max, onOverChange }) => {
  const length = useTextLength(textareaRef);
  const isOver = length > max;
  React.useEffect(() => {
    onOverChange(isOver);
    return () => onOverChange(false);
  }, [isOver, onOverChange]);
  return (
    <p className={`${styles['characterCounter']} ${isOver ? styles['characterCounterOver'] : ''}`}>
      {count(length)} / {count(max)} · {isOver ? `${count(length - max)} over` : `${count(max - length)} left`}
      {/* Read out once, not on every key. */}
      <span className="visually-hidden" role="status">{isOver ? 'This comment is too long.' : ''}</span>
    </p>
  );
};

export default CharacterCounter;
