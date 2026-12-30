import React from 'react';

/** Characters in an uncontrolled textarea, mounted together with the caller. Code that sets its value fires `input` too. */
export const useTextLength = (textareaRef: React.RefObject<HTMLTextAreaElement | null>): number => {
  const [length, setLength] = React.useState(0);
  React.useLayoutEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return undefined;
    const measure = () => setLength(textarea.value.length);
    measure();
    textarea.addEventListener('input', measure);
    return () => textarea.removeEventListener('input', measure);
  }, [textareaRef]);
  return length;
};
