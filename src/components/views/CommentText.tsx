import React from 'react';
import { linkifyPlainText } from '../LinkifiedText';
import * as styles from '../../styles/comments.module.css';

/** Characters rendered while closed: more than four lines hold, so a very long comment stays cheap. */
const CLOSED_LENGTH = 2000;

interface CommentTextProps {
  text: string;
  /** See LinkifiedText. */
  stopPropagation?: boolean;
}

/** A comment's text, cut at four lines. "..more" shows only when some of it is hidden. */
const CommentText: React.FC<CommentTextProps> = ({ text, stopPropagation = true }) => {
  const textRef = React.useRef<HTMLSpanElement>(null);
  const [isExpanded, setIsExpanded] = React.useState(false);
  const [isCut, setIsCut] = React.useState(false);
  const isLong = text.length > CLOSED_LENGTH;

  // Another text (an edit) starts closed.
  React.useEffect(() => setIsExpanded(false), [text]);

  React.useLayoutEffect(() => {
    const element = textRef.current;
    if (!element || isExpanded) return undefined;
    const measure = () => setIsCut(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, isExpanded]);

  const nodes = React.useMemo(
    () => linkifyPlainText(isExpanded ? text : text.slice(0, CLOSED_LENGTH), { stopPropagation }),
    [text, isExpanded, stopPropagation],
  );
  return (
    <>
      <span ref={textRef} className={isExpanded ? undefined : styles['commentTextClosed']}>{nodes}</span>
      {(isCut || isLong || isExpanded) && (
        <button
          type="button"
          className={styles['commentTextToggle']}
          aria-expanded={isExpanded}
          // The row around it opens the reply box on clicks and keys.
          onClick={(e) => {
            e.stopPropagation();
            setIsExpanded(!isExpanded);
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {isExpanded ? '..less' : '..more'}
        </button>
      )}
    </>
  );
};

export default CommentText;
