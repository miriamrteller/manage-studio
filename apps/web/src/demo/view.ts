import queryClient from '@/lib/query-client';
import { signInAs, type DemoView } from './demoClient';
import { DEMO_HOME } from './seed';

/** The demo bar's Studio / Client switch: sign in as that example user and open their home page (or `hash`). */
export function switchView(view: DemoView, hash?: string) {
  signInAs(view);
  queryClient.clear();
  window.location.hash = hash ?? (view === 'admin' ? DEMO_HOME.admin : DEMO_HOME.client);
}
