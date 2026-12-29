import React from 'react';
import { Link, createSearchParams, useLocation } from 'react-router-dom';
import CommentAlert from './CommentAlert';

/** Signed out, under an open comment: logging in comes back to this page. */
const LoginAlert: React.FC<{ to: string }> = ({ to }) => {
  const { pathname, search } = useLocation();
  const loginSearch = createSearchParams({ redirectUrl: pathname + search }).toString();
  return (
    <CommentAlert>
      <Link to={{ pathname: '/login', search: loginSearch }}>Log in</Link> {to}
    </CommentAlert>
  );
};

export default LoginAlert;
