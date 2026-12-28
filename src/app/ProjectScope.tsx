import { Outlet, useParams } from 'react-router-dom';
import { useEffect } from 'react';
import { ErrorNotice, Spinner } from '../components/ui';
import { NotFound } from './NotFound';
import { isUuid } from '../lib/ids';
import { LAST_PROJECT_KEY, writeStored } from '../lib/storage';
import { LiveProvider } from '../live/LiveProvider';
import { useProject } from './queries';

/** Makes sure the project in the address exists for this person before any project page renders. */
export function ProjectScope() {
  const { projectId } = useParams();
  const valid = isUuid(projectId);
  const { project, isPending, isError, error, refetch } = useProject(valid ? projectId : undefined);

  useEffect(() => {
    if (project) writeStored(LAST_PROJECT_KEY, project.id);
  }, [project]);

  if (!valid) return <NotFound />;
  if (isPending) return <Spinner />;
  if (isError) return <ErrorNotice error={error} onRetry={() => void refetch()} />;
  if (!project) return <NotFound />;
  return (
    <LiveProvider projectId={project.id}>
      <Outlet context={project} />
    </LiveProvider>
  );
}
