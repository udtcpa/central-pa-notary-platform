import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { ToastProvider } from '@central-pa-notary/ui';
import { ErrorBoundary } from '../shared/errors';
import { isWrongHost, NotFound } from '../shared/host';
import { BookingApp } from './BookingApp';
import '../styles.css';

const queryClient = new QueryClient();

async function enableMocks() {
  if (import.meta.env.VITE_USE_MSW !== 'true') return;
  const { startBookingMocks } = await import('./mocks');
  await startBookingMocks();
}

const root = document.getElementById('root');
if (root) {
  void enableMocks().then(() => {
    createRoot(root).render(
      <StrictMode>
        <ErrorBoundary>
          <QueryClientProvider client={queryClient}>
            <ToastProvider>
              <BrowserRouter>
                {isWrongHost('booking', window.location.hostname) ? <NotFound /> : <BookingApp />}
              </BrowserRouter>
            </ToastProvider>
          </QueryClientProvider>
        </ErrorBoundary>
      </StrictMode>,
    );
  });
}
