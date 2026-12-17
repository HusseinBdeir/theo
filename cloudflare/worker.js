const PUBLIC_EXACT = new Set([
  '/index.html',
  '/reset.html',
  '/recovery/reader.js',
  '/recovery/reader.css',
  '/recovery/index.html',
  '/recovery/vault.mjs',
  '/recovery/demo.theovault',
  '/sw.js',
  '/manifest.json',
  '/favicon.ico',
  '/icon.svg',
  '/icon-180.png',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-512-maskable.png',
  '/theo-hub-bundle.zip',
  '/install.ps1',
  '/assets/Sync-Apple-Health.shortcut',
  '/assets/Voice-to-Plan.shortcut',
  '/assets/Text-to-Plan.shortcut',
  '/assets/Screenshot-to-Plan.shortcut',
  '/command/index.html',
  '/planner/index.html',
]);

const PUBLIC_PREFIXES = ['/brand/', '/css/', '/js/'];

function isAllowedPath(pathname) {
  if (PUBLIC_EXACT.has(pathname)) return true;
  if (pathname.includes('..') || pathname.includes('//')) return false;
  return PUBLIC_PREFIXES.some((p) => pathname.startsWith(p));
}

function applySecurityHeaders(headers, pathname) {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Frame-Options', 'DENY');
  if (
    pathname === '/index.html' ||
    pathname === '/reset.html' ||
    pathname === '/sw.js' ||
    pathname === '/manifest.json' ||
    pathname === '/command/index.html' ||
    pathname === '/planner/index.html' ||
    pathname === '/theo-hub-bundle.zip' ||
    pathname === '/install.ps1' ||
    pathname.endsWith('.shortcut')
  ) {
    headers.set('Cache-Control', 'no-cache');
  }
  if (pathname.startsWith('/assets/') && pathname.endsWith('.shortcut')) {
    const fname = pathname.slice('/assets/'.length);
    headers.set('Content-Type', 'application/octet-stream');
    headers.set('Content-Disposition', `attachment; filename="${fname}"`);
  }
  if (pathname.startsWith('/recovery/')) {
    headers.set('Cache-Control', 'private, no-store');
    headers.set('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'");
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    if (pathname.endsWith('.mjs')) headers.set('Content-Type', 'text/javascript');
  }
  if (pathname === '/install.ps1') {
    headers.set('Content-Type', 'text/plain; charset=utf-8');
  }
  if (pathname === '/theo-hub-bundle.zip') {
    headers.set('Content-Type', 'application/zip');
  }
}

// A random per-device grant authorizes one immutable snapshot. No listing or
// writes on this endpoint. The decryption key never reaches the worker.
async function readSnapshot(request, bucket) {
  const headers = {
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Type': 'application/octet-stream'
  };
  const denied = () => new Response(null, {status: 404, headers});
  const token = /^Bearer ([a-f0-9]{64})$/i.exec(request.headers.get('Authorization') || '');
  if (!token || request.method !== 'GET' || !bucket || new URL(request.url).search) return denied();
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token[1].toLowerCase()));
  const id = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('');
  const grant = await bucket.get('grants/' + id);
  // A v1 grant contains just the root. A library adds an explicit allowlist
  // of encrypted volumes. Knowing a different object's hash grants no access.
  if (!grant || grant.size < 64 || grant.size > 1048576) return denied();
  let list = await grant.text();
  // Device grants and the single publisher's current version are independent.
  // Advancing a feed never writes or resurrects its device grants.
  if (/^feed:[a-f0-9]{64}$/.test(list)) {
    const latest = await bucket.get('feeds/' + list.slice(5));
    if (!latest || latest.size < 64 || latest.size > 1048576) return denied();
    list = await latest.text();
  }
  const parts = list.split('\n');
  const requested = request.headers.get('X-Theo-Part');
  const digest = requested === null ? parts[0] : requested;
  if (!/^[a-f0-9]{64}$/.test(digest) || (requested !== null && parts.indexOf(digest, 1) < 0)) return denied();
  const snapshot = await bucket.get('snapshots/' + digest);
  if (!snapshot || snapshot.size > 64 * 1024 * 1024) return denied();
  headers['Content-Length'] = String(snapshot.size);
  return new Response(snapshot.body, {headers});
}

export default {
  async fetch(request, env) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405 });
    }
    const url = new URL(request.url);
    if (url.pathname === '/api/recovery') return readSnapshot(request, env.RECOVERY);
    if (url.pathname === '/recovery') return Response.redirect(url.origin + '/recovery/', 302);
    let rawPath;
    try {
      rawPath = decodeURIComponent(url.pathname);
    } catch {
      return new Response('Bad Request', { status: 400, headers: { 'X-Content-Type-Options': 'nosniff' } });
    }
    let pathname = rawPath === '/recovery/' ? '/recovery/index.html' : rawPath;
    if (pathname === '/') pathname = '/index.html';
    else if (pathname === '/command' || pathname === '/command/') pathname = '/command/index.html';
    else if (pathname === '/planner' || pathname === '/planner/') pathname = '/planner/index.html';

    if (!isAllowedPath(pathname)) {
      return new Response('Not Found', {
        status: 404,
        headers: { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' },
      });
    }
    const targetUrl = new URL(pathname, url.origin);
    const assetReq = new Request(targetUrl.toString(), {
      method: request.method,
      headers: request.headers,
    });
    const assetRes = await env.ASSETS.fetch(assetReq);
    if (!assetRes || assetRes.status === 404) {
      return new Response('Not Found', {
        status: 404,
        headers: { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' },
      });
    }
    const headers = new Headers(assetRes.headers);
    applySecurityHeaders(headers, pathname);
    return new Response(assetRes.body, {
      status: assetRes.status,
      statusText: assetRes.statusText,
      headers,
    });
  },
};
