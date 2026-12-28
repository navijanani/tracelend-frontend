import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useApi } from '../../auth/AuthProvider';
import { ErrorNotice, PageTitle, Spinner } from '../../components/ui';
import { copy, describeError } from '../../copy';
import { keys, useProjects } from '../../app/queries';
import { ago } from '../../lib/format';
import { LAST_PROJECT_KEY, readStored, writeStored } from '../../lib/storage';

/** The front door: straight into the last project if there is one, otherwise the list. */
export function HomeRedirect() {
  const projects = useProjects();
  if (projects.isPending) return <Spinner />;
  if (projects.data) {
    const last = readStored(LAST_PROJECT_KEY);
    const target = projects.data.find((p) => p.id === last) ?? (projects.data.length === 1 ? projects.data[0] : undefined);
    if (target) return <Navigate to={`/p/${target.id}/traces`} replace />;
  }
  return <Navigate to="/projects" replace />;
}

export function ProjectsPage() {
  const api = useApi();
  const queryClient = useQueryClient();
  const projects = useProjects();
  const [name, setName] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: (n: string) => api.createProject(n),
    onSuccess: async (project) => {
      setName('');
      setMessage(copy.projects.created);
      writeStored(LAST_PROJECT_KEY, project.id);
      await queryClient.invalidateQueries({ queryKey: keys.projects });
    },
  });

  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 4000);
    return () => clearTimeout(t);
  }, [message]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (trimmed) create.mutate(trimmed);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle title={copy.projects.title} subtitle={copy.projects.subtitle} />

      <form onSubmit={submit} className="panel mb-8 flex flex-wrap items-end gap-3 p-4">
        <div className="min-w-[14rem] flex-1">
          <label htmlFor="project-name" className="label">
            {copy.projects.nameLabel}
          </label>
          <input
            id="project-name"
            className="field"
            maxLength={120}
            placeholder={copy.projects.namePlaceholder}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <button type="submit" className="btn btn-primary h-10" disabled={create.isPending || name.trim() === ''}>
          {create.isPending ? copy.projects.creating : copy.projects.create}
        </button>
        <div className="w-full" aria-live="polite">
          {message && <p className="text-sm text-accent">{message}</p>}
          {create.isError && <p className="text-sm text-danger">{describeError(create.error)}</p>}
        </div>
      </form>

      {projects.isPending && <Spinner />}
      {projects.isError && <ErrorNotice error={projects.error} onRetry={() => void projects.refetch()} />}
      {projects.data && projects.data.length === 0 && (
        <div className="py-10 text-center">
          <h2 className="display text-2xl">{copy.projects.emptyTitle}</h2>
          <p className="mx-auto mt-2 max-w-md text-soft">{copy.projects.emptyBody}</p>
        </div>
      )}
      {projects.data && projects.data.length > 0 && (
        <ul className="panel divide-y divide-line">
          {projects.data.map((p) => (
            <li key={p.id}>
              <Link
                to={`/p/${p.id}/traces`}
                onClick={() => writeStored(LAST_PROJECT_KEY, p.id)}
                className="flex items-center justify-between gap-4 px-5 py-4 transition-colors hover:bg-sunken"
              >
                <span>
                  <span className="block font-medium">{p.name}</span>
                  <span className="text-sm text-soft">Created {ago(p.createdAt)}</span>
                </span>
                <span className="chip chip-neutral">{copy.projects.roleLabel[p.role]}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
