import { useQueryClient } from '@tanstack/react-query';
import { NavLink, Outlet, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { Logo } from '../components/ui';
import { copy } from '../copy';
import { isUuid } from '../lib/ids';
import { useTheme } from '../lib/theme';
import { useProjects } from './queries';

function ThemeButton() {
  const { choice, cycle } = useTheme();
  const label = choice === 'system' ? 'Match system' : choice === 'light' ? 'Light' : 'Dark';
  return (
    <button type="button" className="btn btn-quiet px-2.5" onClick={cycle} aria-label={`${copy.nav.theme}: ${label}. Click to change.`} title={`${copy.nav.theme}: ${label}`}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        {choice === 'dark' ? (
          <path d="M13 9.5A5.5 5.5 0 016.5 3 5.5 5.5 0 1013 9.5z" />
        ) : choice === 'light' ? (
          <>
            <circle cx="8" cy="8" r="3" />
            <path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5M3.4 3.4l1 1M11.6 11.6l1 1M3.4 12.6l1-1M11.6 4.4l1-1" />
          </>
        ) : (
          <>
            <circle cx="8" cy="8" r="6" />
            <path d="M8 2a6 6 0 000 12z" fill="currentColor" />
          </>
        )}
      </svg>
    </button>
  );
}

/** "Alerts" in the menu, with the number of firing alerts when there are any (M11a). */
function AlertsLink({ projectId, firing, className }: { projectId: string; firing: number; className: (s: { isActive: boolean }) => string }) {
  return (
    <NavLink to={`/p/${projectId}/alerts`} className={className} aria-label={firing > 0 ? copy.nav.alertsFiring(firing) : undefined}>
      {copy.nav.alerts}
      {firing > 0 && <span aria-hidden="true" className="ml-1.5 rounded-full bg-danger-wash px-1.5 py-0.5 text-[11px] font-semibold text-danger" data-testid="firing-count">{firing}</span>}
    </NavLink>
  );
}

export function AppShell() {
  const auth = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { projectId } = useParams();
  const projects = useProjects({ refetchInterval: 60_000 });   // keeps the firing-alerts count fresh
  const current = isUuid(projectId) ? projectId : undefined;

  const linkClass = ({ isActive }: { isActive: boolean }) =>
    `whitespace-nowrap rounded px-2.5 py-1.5 text-sm font-medium transition-colors ${isActive ? 'bg-sunken text-ink' : 'text-soft hover:text-ink'}`;

  return (
    <div className="min-h-screen">
      <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        {copy.nav.skip}
      </a>
      <header className="sticky top-0 z-30 border-b border-line glass">
        <div className="mx-auto flex h-14 max-w-[88rem] items-center gap-4 px-4 sm:px-6">
          <NavLink to="/projects" aria-label={`${copy.appName}, ${copy.nav.projects}`}>
            <Logo />
          </NavLink>
          {projects.data && projects.data.length > 0 && (
            <>
              <span className="text-faint" aria-hidden="true">/</span>
              <label className="sr-only" htmlFor="project-switcher">
                {copy.nav.switchProject}
              </label>
              <select
                id="project-switcher"
                className="field-sm min-w-0 max-w-[14rem] truncate font-medium"
                value={current ?? ''}
                onChange={(e) => e.target.value && navigate(`/p/${e.target.value}/traces`)}
              >
                {!current && <option value="">{copy.nav.switchProject}</option>}
                {projects.data.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </>
          )}
          <div className="ml-auto flex items-center gap-1">
            <ThemeButton />
            <span className="mx-2 hidden max-w-[12rem] truncate text-sm text-soft 2xl:inline" title={auth.email ?? undefined}>
              {auth.email}
            </span>
            <button
              type="button"
              className="btn btn-quiet whitespace-nowrap"
              onClick={() => {
                void auth.signOut().then(() => queryClient.clear());
              }}
            >
              {copy.nav.signOut}
            </button>
          </div>
        </div>
        {/* the project pages get their own row: there are too many to sit beside the brand and controls */}
        {current && (
          <nav className="mx-auto flex max-w-[88rem] items-center gap-1 overflow-x-auto px-2 pb-2 sm:px-4" aria-label="Project">
            <NavLink to={`/p/${current}/traces`} className={linkClass}>
              {copy.nav.traces}
            </NavLink>
            <NavLink to={`/p/${current}/logs`} className={linkClass}>
              {copy.nav.logs}
            </NavLink>
            <NavLink to={`/p/${current}/incidents`} className={linkClass}>
              {copy.nav.incidents}
            </NavLink>
            <NavLink to={`/p/${current}/health`} className={linkClass}>
              {copy.nav.health}
            </NavLink>
            <NavLink to={`/p/${current}/map`} className={linkClass}>
              {copy.nav.map}
            </NavLink>
            <NavLink to={`/p/${current}/metrics`} className={linkClass}>
              {copy.nav.metrics}
            </NavLink>
            <NavLink to={`/p/${current}/endpoints`} className={linkClass}>
              {copy.nav.endpoints}
            </NavLink>
            <NavLink to={`/p/${current}/slow-queries`} className={linkClass}>
              {copy.nav.slowQueries}
            </NavLink>
            <NavLink to={`/p/${current}/live`} className={linkClass}>
              {copy.nav.live}
            </NavLink>
            <NavLink to={`/p/${current}/errors`} className={linkClass}>
              {copy.nav.errors}
            </NavLink>
            <NavLink to={`/p/${current}/unusual`} className={linkClass}>
              {copy.nav.unusual}
            </NavLink>
            <NavLink to={`/p/${current}/deployments`} className={linkClass}>
              {copy.nav.deployments}
            </NavLink>
            <AlertsLink projectId={current} firing={projects.data?.find((p) => p.id === current)?.firingAlerts ?? 0} className={linkClass} />
            <NavLink to={`/p/${current}/settings`} className={linkClass}>
              {copy.nav.settings}
            </NavLink>
          </nav>
        )}
      </header>
      <main id="content" className="mx-auto max-w-[88rem] px-4 py-8 sm:px-6">
        <Outlet />
      </main>
    </div>
  );
}
