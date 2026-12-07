import '@fontsource/archivo/400.css';
import '@fontsource/archivo/600.css';
import '@fontsource/archivo/800.css';
import '@fontsource/archivo/900.css';
import '@fontsource/instrument-serif/400.css';
import '@fontsource/instrument-serif/400-italic.css';
import './styles.css';
import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from './lib/api';
import { Loading } from './components/ui';
import { ParticipantRoot } from './participant/ParticipantRoot';

const AdminApp = lazy(() => import('./admin/AdminApp'));
const PresentScreen = lazy(() => import('./present/PresentScreen'));

const qc = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: false, // realtime layer handles focus/reconnect
      retry: (n, err) => !(err instanceof ApiError && [401, 403, 404].includes(err.status)) && n < 3,
      retryDelay: (n) => Math.min(1000 * 2 ** n, 8000),
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <Suspense fallback={<div className="min-h-dvh bg-ink"><Loading /></div>}>
          <Routes>
            <Route path="/admin/*" element={<AdminApp />} />
            <Route path="/present" element={<PresentScreen />} />
            <Route path="/*" element={<ParticipantRoot />} />
          </Routes>
        </Suspense>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);

// Service worker only in production builds (never caches API/media/invite links — see sw.js).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
