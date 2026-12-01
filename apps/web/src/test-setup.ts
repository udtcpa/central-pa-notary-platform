import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { setupServer } from 'msw/node';
import { resetPublicMocks, publicHandlers } from '@central-pa-notary/api-client/msw-public';
import { portalHandlers } from '@central-pa-notary/api-client/msw-portal';
import { adminHandlers, resetAdminMocks } from '@central-pa-notary/api-client/msw-admin';

const server = setupServer(...publicHandlers, ...portalHandlers, ...adminHandlers);

beforeAll(() => server.listen({ onUnhandledRequest: 'bypass' }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
  resetPublicMocks();
  resetAdminMocks();
  sessionStorage.clear();
});
afterAll(() => server.close());
