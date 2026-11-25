import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else out.push(path);
  }
  return out;
}

const booking = walk('apps/web/dist/booking').filter(
  (path) => path.endsWith('.js') || path.endsWith('.html'),
);
const admin = walk('apps/web/dist/admin');
const bookingText = booking.map((path) => readFileSync(path, 'utf8')).join('\n');
const banned = ['/api/admin', 'maps.googleapis.com', 'maps.google.com', 'pk.eyJ'];
const hits = banned.filter((needle) => bookingText.includes(needle));
if (hits.length > 0) {
  console.error(`Booking build contains forbidden strings: ${hits.join(', ')}`);
  process.exit(1);
}
if (!admin.some((path) => path.endsWith('index.html'))) {
  console.error('Admin build is missing index.html');
  process.exit(1);
}
if (!booking.some((path) => path.endsWith('index.html'))) {
  console.error('Booking build is missing index.html');
  process.exit(1);
}
console.log('web bundle check ok');
