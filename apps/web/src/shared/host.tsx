export type Surface = 'booking' | 'admin';

export function isWrongHost(surface: Surface, hostname: string): boolean {
  const host = hostname.split(':')[0] ?? hostname;
  if (surface === 'booking') return host === 'app.centralpanotary.com' || host === 'app.localhost';
  return host === 'book.centralpanotary.com' || host === 'book.localhost';
}

export function NotFound() {
  return (
    <main>
      <h1>That page is not available.</h1>
      <p>We can't show anything else about it.</p>
    </main>
  );
}
