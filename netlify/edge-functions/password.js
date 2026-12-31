// An optional lock. Set SITE_PASSWORD in Netlify and the whole site, data included, asks for it.
// It does nothing while SITE_PASSWORD is not set. A project kept private on Netlify doesn't need it.
export default async (request) => {
  const password = Netlify.env.get('SITE_PASSWORD');
  if (!password) return;

  const [scheme, encoded = ''] = (request.headers.get('authorization') ?? '').split(' ');
  if (scheme === 'Basic') {
    try {
      const given = atob(encoded); // "name:password", and any name will do
      if (given.slice(given.indexOf(':') + 1) === password) return;
    } catch {
      // Not readable: ask again.
    }
  }
  return new Response('A password is needed.', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="Breakout Desk"' } });
};

export const config = { path: '/*' };
