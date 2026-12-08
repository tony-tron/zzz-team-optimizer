import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@/styles/tokens.css';
import '@/styles/responsive.css';
import { OptimizerProvider } from '@/context';
import { initFirebaseAnalytics } from '@/services/firebase';
import { UserProfileProvider } from '@/state';
import { initPwaInstallListeners } from './features/settings/pwaInstallStore';
import { App } from './App';

initPwaInstallListeners();
void initFirebaseAnalytics();

registerSW({
  immediate: true,
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UserProfileProvider>
      <OptimizerProvider>
        <App />
      </OptimizerProvider>
    </UserProfileProvider>
  </StrictMode>
);
