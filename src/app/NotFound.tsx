import { Link } from 'react-router-dom';
import { EmptyState } from '../components/ui';
import { copy } from '../copy';

export function NotFound() {
  return (
    <EmptyState
      title={copy.states.notFoundTitle}
      action={
        <Link className="btn btn-primary" to="/projects">
          {copy.states.goHome}
        </Link>
      }
    >
      {copy.states.notFoundBody}
    </EmptyState>
  );
}
