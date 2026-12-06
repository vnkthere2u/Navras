import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { startAutoUpdate } from './lib/update';
import './lib/install';
import { useStore } from './lib/store';
import './index.css';
import App from './App';

startAutoUpdate(() => ['loading', 'locked'].includes(useStore.getState().phase));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
