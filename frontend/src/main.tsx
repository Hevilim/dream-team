import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { AppProviders } from '@/app/providers';
import { router } from '@/app/router';
import { AppErrorBoundary } from '@/features/errors/ErrorPages';
import { initI18n } from '@/i18n';
import './styles/index.css';

async function bootstrap() {
  // Translations must be ready before the first paint to avoid a flash of English.
  await initI18n().catch((err) => console.error('[i18n] init failed', err));
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <AppErrorBoundary>
        <AppProviders>
          <RouterProvider router={router} />
        </AppProviders>
      </AppErrorBoundary>
    </StrictMode>,
  );
}

void bootstrap();
