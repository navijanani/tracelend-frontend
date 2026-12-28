import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireAuth, ResetPage, SignInPage, SignUpPage } from '../features/auth/AuthPages';
import { HomeRedirect, ProjectsPage } from '../features/projects/ProjectsPage';
import { ErrorDetailPage } from '../features/errors/ErrorDetailPage';
import { ErrorsPage } from '../features/errors/ErrorsPage';
import { LivePage } from '../features/live/LivePage';
import { LogsPage } from '../features/logs/LogsPage';
import { MapPage } from '../features/map/MapPage';
import { EndpointDetailPage } from '../features/metrics/EndpointDetailPage';
import { EndpointsPage } from '../features/metrics/EndpointsPage';
import { MetricsPage } from '../features/metrics/MetricsPage';
import { SlowQueriesPage } from '../features/metrics/SlowQueriesPage';
import { SettingsPage } from '../features/settings/SettingsPage';
import { TraceExplorerPage } from '../features/traces/TraceExplorerPage';
import { TracePage } from '../features/waterfall/TracePage';
import { AppShell } from './AppShell';
import { NotFound } from './NotFound';
import { ProjectScope } from './ProjectScope';
import { AlertsPage } from '../features/alerts/AlertsPage';
import { DeploymentsPage } from '../features/deployments/DeploymentsPage';
import { UnusualPage } from '../features/anomalies/UnusualPage';
import { HealthPage } from '../features/health/HealthPage';
import { IncidentsPage } from '../features/incidents/IncidentsPage';
import { IncidentPage } from '../features/incidents/IncidentPage';

export function App() {
  return (
    <Routes>
      <Route path="/sign-in" element={<SignInPage />} />
      <Route path="/sign-up" element={<SignUpPage />} />
      <Route path="/reset" element={<ResetPage />} />
      <Route
        element={
          <RequireAuth>
            <AppShell />
          </RequireAuth>
        }
      >
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/projects" element={<ProjectsPage />} />
        <Route path="/p/:projectId" element={<ProjectScope />}>
          <Route index element={<Navigate to="traces" replace />} />
          <Route path="traces" element={<TraceExplorerPage />} />
          <Route path="traces/:traceId" element={<TracePage />} />
          <Route path="logs" element={<LogsPage />} />
          <Route path="map" element={<MapPage />} />
          <Route path="metrics" element={<MetricsPage />} />
          <Route path="endpoints" element={<EndpointsPage />} />
          <Route path="endpoints/detail" element={<EndpointDetailPage />} />
          <Route path="slow-queries" element={<SlowQueriesPage />} />
          <Route path="live" element={<LivePage />} />
          <Route path="errors" element={<ErrorsPage />} />
          <Route path="errors/detail" element={<ErrorDetailPage />} />
          <Route path="alerts" element={<AlertsPage />} />
          <Route path="incidents" element={<IncidentsPage />} />
          <Route path="incidents/:incidentId" element={<IncidentPage />} />
          <Route path="health" element={<HealthPage />} />
          <Route path="unusual" element={<UnusualPage />} />
          <Route path="deployments" element={<DeploymentsPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
