import React from 'react';

const NOTICE_MS = 6000;

/** The short-lived line under a comments heading. */
export const useCommentsNotice = () => {
  const [notice, setNotice] = React.useState<{ text: string } | null>(null);
  React.useEffect(() => {
    if (!notice) return undefined;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  /** A new object each time, so the same notice again starts its time over. */
  const showNotice = React.useCallback((text: string) => setNotice({ text }), []);
  return { notice, showNotice };
};
