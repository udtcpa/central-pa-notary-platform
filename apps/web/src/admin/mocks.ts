import { setupWorker } from 'msw/browser';
import { adminHandlers } from '@central-pa-notary/api-client/msw-admin';

export async function startAdminMocks() {
  const worker = setupWorker(...adminHandlers);
  await worker.start({ onUnhandledRequest: 'bypass' });
}
