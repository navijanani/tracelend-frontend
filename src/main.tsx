import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { readConfig } from './api/config';
import { App } from './app/App';
import { createQueryClient } from './app/queries';
import { AuthProvider } from './auth/AuthProvider';
import { createSupabase } from './auth/supabase';
import { ConfigProblem } from './app/ConfigProblem';
import './styles.css';

const { config, problems } = readConfig();
const root = createRoot(document.getElementById('root')!);

if (!config) {
  root.render(<ConfigProblem problems={problems} />);
} else {
  const supabase = createSupabase(config);
  const queryClient = createQueryClient();
  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <AuthProvider backend={supabase.auth} apiBaseUrl={config.apiBaseUrl} onSignedOut={() => queryClient.clear()}>
          <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            <App />
          </BrowserRouter>
        </AuthProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
}
