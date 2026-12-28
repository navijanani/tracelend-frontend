import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import type { ApiKey, KeyScope, Member, Role } from '../../api/schemas';
import { useCurrentProject } from '../../app/ProjectContext';
import { keys, useMe } from '../../app/queries';
import { useApi } from '../../auth/AuthProvider';
import { ConfirmDialog, KeyOnceDialog } from '../../components/Dialogs';
import { ErrorNotice, PageTitle, Spinner } from '../../components/ui';
import { copy, describeError } from '../../copy';
import { ago } from '../../lib/format';
import { LAST_PROJECT_KEY, writeStored } from '../../lib/storage';
import { RetentionSection } from './RetentionSection';

const atLeastAdmin = (r: Role) => r === 'admin' || r === 'owner';

export function SettingsPage() {
  const project = useCurrentProject();
  const isAdmin = atLeastAdmin(project.role);
  return (
    <div className="mx-auto max-w-3xl space-y-10">
      <PageTitle title={copy.settings.title} subtitle={project.name} />
      {!isAdmin && <p className="rounded-lg border border-line bg-sunken px-4 py-3 text-soft">{copy.settings.viewerNote}</p>}
      <PeopleSection projectId={project.id} myRole={project.role} />
      <KeysSection projectId={project.id} isAdmin={isAdmin} />
      <RetentionSection projectId={project.id} />
    </div>
  );
}

function PeopleSection({ projectId, myRole }: { projectId: string; myRole: Role }) {
  const api = useApi();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const me = useMe();
  const isAdmin = atLeastAdmin(myRole);
  const members = useQuery({ queryKey: keys.members(projectId), queryFn: () => api.listMembers(projectId) });
  const invites = useQuery({ queryKey: keys.invites(projectId), queryFn: () => api.listInvites(projectId), enabled: isAdmin });
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [notice, setNotice] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);

  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: keys.members(projectId) }), qc.invalidateQueries({ queryKey: keys.invites(projectId) })]);

  const add = useMutation({
    mutationFn: () => api.addMember(projectId, email.trim(), role),
    onSuccess: async (r) => {
      setNotice(r.status === 'added' ? copy.settings.members.added : copy.settings.members.invited);
      setEmail('');
      await refresh();
    },
  });
  const change = useMutation({ mutationFn: (v: { userId: string; role: Role }) => api.changeRole(projectId, v.userId, v.role), onSuccess: refresh });
  const remove = useMutation({
    mutationFn: (m: Member) => api.removeMember(projectId, m.userId),
    onSuccess: async (_d, m) => {
      setRemoving(null);
      if (m.userId === me.data?.id) {
        writeStored(LAST_PROJECT_KEY, null);
        await qc.invalidateQueries({ queryKey: keys.projects });
        navigate('/projects');
      } else await refresh();
    },
    onSettled: () => setRemoving(null),
  });
  const cancelInvite = useMutation({ mutationFn: (e: string) => api.cancelInvite(projectId, e), onSuccess: refresh });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (email.trim()) add.mutate();
  };

  const canEdit = (m: Member) => isAdmin && m.userId !== me.data?.id && (myRole === 'owner' || m.role !== 'owner');
  const roleChoices: Role[] = myRole === 'owner' ? ['viewer', 'admin', 'owner'] : ['viewer', 'admin'];
  const mutationError = add.error ?? change.error ?? remove.error ?? cancelInvite.error;

  return (
    <section aria-labelledby="people-h">
      <h2 id="people-h" className="display text-2xl">{copy.settings.members.title}</h2>
      <p className="mt-1 text-soft">{copy.settings.members.subtitle}</p>

      {isAdmin && (
        <form onSubmit={submit} className="panel mt-4 flex flex-wrap items-end gap-3 p-4">
          <div className="min-w-[14rem] flex-1">
            <label htmlFor="member-email" className="label">{copy.settings.members.emailLabel}</label>
            <input id="member-email" type="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="member-role" className="label">{copy.settings.members.roleLabel}</label>
            <select id="member-role" className="field w-32" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {roleChoices.map((r) => <option key={r} value={r}>{copy.projects.roleLabel[r]}</option>)}
            </select>
          </div>
          <button type="submit" className="btn btn-primary h-10" disabled={add.isPending || !email.trim()}>
            {add.isPending ? copy.settings.members.adding : copy.settings.members.add}
          </button>
          <p className="hint w-full text-xs">{copy.settings.members.roleHelp[role]}</p>
        </form>
      )}
      <div aria-live="polite" className="mt-3">
        {notice && <p className="text-sm text-accent">{notice}</p>}
        {mutationError && <p role="alert" className="text-sm text-danger">{describeError(mutationError)}</p>}
      </div>

      {members.isPending && <Spinner />}
      {members.isError && <ErrorNotice error={members.error} onRetry={() => void members.refetch()} />}
      {members.data && (
        <ul className="panel mt-3 divide-y divide-line">
          {members.data.map((m) => {
            const self = m.userId === me.data?.id;
            return (
              <li key={m.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{m.displayName || m.email}{self && <span className="chip chip-accent ml-2">{copy.settings.members.you}</span>}</p>
                  {m.displayName && <p className="truncate text-sm text-soft">{m.email}</p>}
                </div>
                {canEdit(m) ? (
                  <>
                    <label className="sr-only" htmlFor={`role-${m.userId}`}>{copy.settings.members.roleLabel} for {m.email}</label>
                    <select id={`role-${m.userId}`} className="field-sm" value={m.role} onChange={(e) => change.mutate({ userId: m.userId, role: e.target.value as Role })}>
                      {roleChoices.map((r) => <option key={r} value={r}>{copy.projects.roleLabel[r]}</option>)}
                    </select>
                  </>
                ) : (
                  <span className="chip chip-neutral">{copy.projects.roleLabel[m.role]}</span>
                )}
                {(canEdit(m) || self) && (
                  <button type="button" className="btn btn-quiet h-8" onClick={() => setRemoving(m)}>
                    {self ? copy.settings.members.leave : copy.settings.members.remove}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {isAdmin && invites.data && invites.data.length > 0 && (
        <div className="mt-6">
          <h3 className="text-sm font-semibold">{copy.settings.members.pendingTitle}</h3>
          <ul className="panel mt-2 divide-y divide-line">
            {invites.data.map((i) => (
              <li key={i.email} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <span className="min-w-0 flex-1 truncate">{i.email}</span>
                <span className="chip chip-neutral">{copy.projects.roleLabel[i.role]}</span>
                <button type="button" className="btn btn-quiet h-8" onClick={() => cancelInvite.mutate(i.email)}>{copy.settings.members.cancelInvite}</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ConfirmDialog
        open={removing !== null}
        title={removing && removing.userId === me.data?.id ? copy.settings.danger.confirmLeaveTitle : copy.settings.danger.confirmRemoveTitle}
        body={removing && removing.userId === me.data?.id ? copy.settings.danger.confirmLeaveBody : copy.settings.danger.confirmRemoveBody}
        confirmLabel={removing && removing.userId === me.data?.id ? copy.settings.members.leave : copy.settings.members.remove}
        busy={remove.isPending}
        onCancel={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </section>
  );
}

function KeysSection({ projectId, isAdmin }: { projectId: string; isAdmin: boolean }) {
  const api = useApi();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: keys.keys(projectId), queryFn: () => api.listKeys(projectId), enabled: isAdmin });
  const [name, setName] = useState('');
  const [scope, setScope] = useState<KeyScope>('ingest');
  const [secret, setSecret] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);

  const create = useMutation({
    mutationFn: () => api.createKey(projectId, name.trim(), scope),
    onSuccess: async (k) => {
      setSecret(k.key);
      setName('');
      await qc.invalidateQueries({ queryKey: keys.keys(projectId) });
    },
  });
  const revoke = useMutation({
    mutationFn: (k: ApiKey) => api.revokeKey(projectId, k.id),
    onSettled: () => setRevoking(null),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.keys(projectId) }),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) create.mutate();
  };

  return (
    <section aria-labelledby="keys-h">
      <h2 id="keys-h" className="display text-2xl">{copy.settings.keys.title}</h2>
      <p className="mt-1 text-soft">{copy.settings.keys.subtitle}</p>
      {!isAdmin ? (
        <p className="hint mt-3">{copy.settings.onlyAdmins}</p>
      ) : (
        <>
          <form onSubmit={submit} className="panel mt-4 flex flex-wrap items-end gap-3 p-4">
            <div className="min-w-[14rem] flex-1">
              <label htmlFor="key-name" className="label">{copy.settings.keys.nameLabel}</label>
              <input id="key-name" className="field" maxLength={120} placeholder={copy.settings.keys.namePlaceholder} value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <label htmlFor="key-scope" className="label">{copy.settings.keys.scopeLabel}</label>
              <select id="key-scope" className="field w-52" value={scope} onChange={(e) => setScope(e.target.value as KeyScope)}>
                <option value="ingest">{copy.settings.keys.scopeIngest}</option>
                <option value="read">{copy.settings.keys.scopeRead}</option>
              </select>
            </div>
            <button type="submit" className="btn btn-primary h-10" disabled={create.isPending || !name.trim()}>
              {create.isPending ? copy.settings.keys.creating : copy.settings.keys.create}
            </button>
          </form>
          {(create.error || revoke.error) && <p role="alert" className="mt-3 text-sm text-danger">{describeError(create.error ?? revoke.error)}</p>}

          {list.isPending && <Spinner />}
          {list.isError && <ErrorNotice error={list.error} onRetry={() => void list.refetch()} />}
          {list.data && list.data.length === 0 && (
            <div className="py-8 text-center">
              <p className="font-medium">{copy.settings.keys.emptyTitle}</p>
              <p className="hint mt-1">{copy.settings.keys.emptyBody}</p>
            </div>
          )}
          {list.data && list.data.length > 0 && (
            <ul className="panel mt-4 divide-y divide-line">
              {list.data.map((k) => (
                <li key={k.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className={`truncate font-medium ${k.revokedAt ? 'text-faint line-through' : ''}`}>{k.name}</p>
                    <p className="text-sm text-soft">
                      <span className="font-mono text-[13px]">tl_{k.prefix}…</span> · {k.lastUsedAt ? copy.settings.keys.lastUsed(ago(k.lastUsedAt)) : copy.settings.keys.neverUsed}
                    </p>
                  </div>
                  <span className="chip chip-neutral">{k.scope === 'ingest' ? 'Ingest' : 'Read'}</span>
                  {k.revokedAt ? (
                    <span className="chip chip-danger">{copy.settings.keys.revoked}</span>
                  ) : (
                    <button type="button" className="btn btn-quiet h-8" onClick={() => setRevoking(k)}>{copy.settings.keys.revoke}</button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <KeyOnceDialog secret={secret} onDone={() => setSecret(null)} />
      <ConfirmDialog
        open={revoking !== null}
        title={copy.settings.danger.confirmRevokeTitle}
        body={copy.settings.danger.confirmRevokeBody}
        confirmLabel={copy.settings.keys.revoke}
        busy={revoke.isPending}
        onCancel={() => setRevoking(null)}
        onConfirm={() => revoking && revoke.mutate(revoking)}
      />
    </section>
  );
}
