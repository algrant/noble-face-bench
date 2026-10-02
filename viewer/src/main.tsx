import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './components/App';
import { useStore } from './store';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// dev-only handle for the end-to-end tests (tests/e2e)
if (import.meta.env.DEV) (window as unknown as { __nfb: unknown }).__nfb = { store: useStore };
