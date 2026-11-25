import app from '../src/index.ts';
import { qrLocationPath, QR_RATE_LIMIT_PER_MINUTE, type QrCodeRow } from '../src/qr.ts';
// extension imports so Node can load the Worker without a bundler

const failures: string[] = [];
function check(name: string, cond: boolean, detail = ''): void {
  if (cond) console.log('  PASS', name);
  else {
    failures.push(detail ? `${name} ${detail}` : name);
    console.log('  FAIL', name, detail);
  }
}

const active: QrCodeRow = {
  id: '01JQRCODE0000000000000001',
  code_active: 1,
  service_type_code: 'ultimate_detailing',
  location_id: '01JDEFAULTLOCULTIMATEDET01',
  location_active: 1,
};

check(
  'active code builds the booking URL',
  qrLocationPath('ud1', active, 'asap').path ===
    '/book?service=ultimate_detailing&special_location_id=01JDEFAULTLOCULTIMATEDET01&source=qr&qr=ud1&when=asap' &&
    qrLocationPath('ud1', active, 'asap').outcome === 'redirect',
);
check('invalid when is dropped', !qrLocationPath('ud1', active, 'tomorrow').path.includes('when='));
check(
  'unknown code',
  qrLocationPath('missing', null, 'asap').path === '/book?qr=missing&qr_status=unknown',
);
check(
  'retired code',
  qrLocationPath('old', { ...active, code_active: 0 }, null).outcome === 'unknown',
);
check(
  'inactive location',
  qrLocationPath('ud1', { ...active, location_active: 0 }, 'future').path.includes(
    'qr_status=location_inactive',
  ) &&
    qrLocationPath('ud1', { ...active, location_active: 0 }, 'future').path.includes('when=future'),
);

interface Call {
  sql: string;
  args: unknown[];
}
function mockDb(opts: { row: QrCodeRow | null; count: number }) {
  const calls: Call[] = [];
  const db = {
    prepare(sql: string) {
      const state = { args: [] as unknown[] };
      const stmt = {
        bind(...args: unknown[]) {
          state.args = args;
          return stmt;
        },
        async first<T>(): Promise<T | null> {
          calls.push({ sql, args: state.args });
          if (sql.includes('rate_limit_buckets')) return { count: opts.count } as T;
          if (sql.includes('FROM qr_codes')) return opts.row as T | null;
          return null;
        },
        async run() {
          calls.push({ sql, args: state.args });
          return { success: true };
        },
      };
      return stmt;
    },
    calls,
  };
  return db;
}

async function get(path: string, count: number, row: QrCodeRow | null) {
  const db = mockDb({ row, count });
  const res = await app.request(
    `http://book.centralpanotary.com${path}`,
    { headers: { 'CF-Connecting-IP': '203.0.113.9' } },
    {
      DB: db,
      EMAIL_ENABLED: 'false',
      ASSETS: { fetch: () => Promise.resolve(new Response()) },
      ENVIRONMENT: 'production',
      ACCESS_TEAM_DOMAIN: 'team.example',
      ACCESS_AUD: 'aud',
    },
  );
  return { res, db };
}

const ok = await get('/q/ud1?when=asap', 1, active);
check('handler is 302 not 404', ok.res.status === 302, String(ok.res.status));
check(
  'handler location matches G-6',
  ok.res.headers.get('Location') ===
    '/book?service=ultimate_detailing&special_location_id=01JDEFAULTLOCULTIMATEDET01&source=qr&qr=ud1&when=asap',
);
const log = ok.db.calls.find((c) => c.sql.includes('qr_scan_log'));
check('scan is logged', log?.args[1] === 'ud1' && log?.args[3] === 'redirect');
check('raw IP is not stored', !JSON.stringify(log?.args).includes('203.0.113.9'));

const missing = await get('/q/nope', 1, null);
check(
  'unknown is 302',
  missing.res.status === 302 &&
    missing.res.headers.get('Location') === '/book?qr=nope&qr_status=unknown',
);

const retired = await get('/q/old', 1, { ...active, code_active: 0 });
check(
  'retired is unknown',
  retired.res.headers.get('Location') === '/book?qr=old&qr_status=unknown',
);

const inactive = await get('/q/ud1', 1, { ...active, location_active: 0 });
check(
  'inactive location status',
  inactive.res.headers.get('Location')?.includes('qr_status=location_inactive') === true,
);
check(
  'inactive still names the service',
  inactive.res.headers.get('Location')?.includes('service=ultimate_detailing') === true,
);

const limited = await get('/q/ud1', QR_RATE_LIMIT_PER_MINUTE + 1, active);
check('over limit is 429', limited.res.status === 429);
check('over limit is not logged', !limited.db.calls.some((c) => c.sql.includes('qr_scan_log')));

if (failures.length) {
  console.error(failures.join('\n'));
  throw new Error(`${failures.length} QR test(s) failed`);
}
console.log('QR tests passed');
