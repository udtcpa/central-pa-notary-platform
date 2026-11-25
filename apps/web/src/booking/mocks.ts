import { setupWorker } from 'msw/browser';
import { publicHandlers } from '@central-pa-notary/api-client/msw-public';
import { portalHandlers } from '@central-pa-notary/api-client/msw-portal';

export async function startBookingMocks() {
  const worker = setupWorker(...publicHandlers, ...portalHandlers);
  await worker.start({ onUnhandledRequest: 'bypass' });
}
