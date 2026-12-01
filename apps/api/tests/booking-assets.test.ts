/**
 * Booking static files: /assets/* pass through, other booking paths stay the SPA entry.
 * Run: node --experimental-strip-types apps/api/tests/booking-assets.test.ts
 */
import assert from 'node:assert/strict';
import app from '../src/index.ts';

const fetched: string[] = [];
const env = {
  EMAIL_ENABLED: 'false',
  ASSETS: {
    fetch(request: Request) {
      const path = new URL(request.url).pathname;
      fetched.push(path);
      const type = path.endsWith('.js')
        ? 'text/javascript'
        : path.endsWith('.css')
          ? 'text/css'
          : 'text/html';
      return Promise.resolve(new Response(path, { headers: { 'content-type': type } }));
    },
  },
};

const html = await app.request('http://book.centralpanotary.com/r/abc', {}, env);
assert.equal(html.status, 200);
assert.equal(html.headers.get('content-type'), 'text/html');
assert.equal(await html.text(), '/book');

const script = await app.request(
  'http://book.centralpanotary.com/assets/booking-BR5j1g0o.js',
  {},
  env,
);
assert.equal(script.status, 200);
assert.equal(script.headers.get('content-type'), 'text/javascript');
assert.equal(await script.text(), '/assets/booking-BR5j1g0o.js');

const adminScript = await app.request(
  'http://app.centralpanotary.com/assets/admin-CetLlhdZ.js',
  {},
  env,
);
assert.equal(adminScript.status, 200);
assert.equal(adminScript.headers.get('content-type'), 'text/javascript');
assert.equal(await adminScript.text(), '/assets/admin-CetLlhdZ.js');

const adminPage = await app.request('http://app.centralpanotary.com/requests', {}, env);
assert.equal(await adminPage.text(), '/admin');

const workersDev = await app.request(
  'http://cpn-api.mrnotarysigning.workers.dev/assets/booking-BR5j1g0o.js',
  {},
  env,
);
assert.equal(workersDev.status, 404);
const bookIndex = await app.request('http://book.centralpanotary.com/book/index.html', {}, env);
assert.equal(bookIndex.status, 200);
assert.equal(await bookIndex.text(), '/book');

const adminIndex = await app.request('http://app.centralpanotary.com/admin/index.html', {}, env);
assert.equal(adminIndex.status, 200);
assert.equal(await adminIndex.text(), '/admin');

assert.deepEqual(fetched, [
  '/book',
  '/assets/booking-BR5j1g0o.js',
  '/assets/admin-CetLlhdZ.js',
  '/admin',
  '/book',
  '/admin',
]);

console.log('booking asset routing passed');
