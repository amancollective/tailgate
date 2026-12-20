// Runs Tailgate.
//   /app/           the app: invoices, quotes, clients, items and settings
//   /d/<link>       the page your customer opens for a quote or invoice
// Settings:
//   PORT, HOST             where to listen (default 127.0.0.1:8080; set HOST=0.0.0.0 on a server)
//   TAILGATE_PASSWORD      your password (needed when not on your own computer)
//   TAILGATE_PUBLIC_URL    the address customers use to open Tailgate, such as https://pay.example.com
//                          (used in links you send and for card payments; default: the address in the browser)
//   TAILGATE_STRIPE_KEY    your Stripe secret key (or enter it in Settings)
//   TAILGATE_DATA_DIR      where everything is kept (default ./data)
//   TAILGATE_TRUST_PROXY   set to 1 behind a proxy such as Render's
//   TAILGATE_SECRET        signs sign-in cookies (made and kept in the data folder if not set)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Store, InputError, invoicesCsv } from './src/store.js';
import { totals, plainAmount } from './src/money.js';
import { docPage, notFoundPage } from './src/page.js';
import { createCheckout, getCheckout, StripeError } from './src/stripe.js';
import { sameText, loadSecret, sessions, readCookie, sessionCookie, limiter, COOKIE } from './src/auth.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.join(here, 'site');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8' };
const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const PAGE_CSP = "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self' https://checkout.stripe.com; frame-ancestors 'none'";
const LOOPBACK = (ip) => ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
const ID = '([a-f0-9]{12})';

export function staticFile(urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath); } catch { return null; }
  if (rel.endsWith('/')) rel += 'index.html';
  const parts = rel.split('/').filter(Boolean);
  if (!parts.length || !['app', 'shared', 'fonts', 'logo.svg', 'logo-on-dark.svg', 'favicon.svg', 'index.html', 'docs.css', 'example.png'].includes(parts[0])) return null;
  if (parts.some((p) => p === '..' || p.startsWith('.'))) return null;
  const file = path.join(SITE, ...parts);
  return file.startsWith(SITE + path.sep) ? file : null;
}

export function createServer({ env = process.env, dataDir, log = console.log, now = () => Date.now(), fetch: doFetch = fetch } = {}) {
  const dir = dataDir ?? env.TAILGATE_DATA_DIR ?? path.join(here, 'data');
  const store = new Store(dir, { now });
  const password = env.TAILGATE_PASSWORD || '';
  const trustProxy = env.TAILGATE_TRUST_PROXY === '1';
  const auth = sessions(loadSecret(env, dir), { now });
  const version = crypto.createHash('sha256').update(password).digest('hex').slice(0, 12);
  const loginLimit = limiter({ max: 10, windowMs: 15 * 60e3, now });
  const pageLimit = limiter({ max: 60, windowMs: 10 * 60e3, now });
  const stripeKey = () => env.TAILGATE_STRIPE_KEY || store.config.stripeKey || '';
  const stripe = () => ({ key: stripeKey(), apiBase: env.TAILGATE_STRIPE_BASE || undefined, fetch: doFetch });
  // Today in the business's own time zone is the server's local date unless TZ is set.
  const today = () => { const d = new Date(now()); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

  const send = (res, status, data, extra = {}) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
    res.end(JSON.stringify(data));
  };
  const html = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': PAGE_CSP, 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' });
    res.end(body);
  };
  const redirect = (res, to, status = 302) => { res.writeHead(status, { Location: to, 'Cache-Control': 'no-store' }); res.end(); };
  const remoteOf = (req) => (trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress : req.socket.remoteAddress);
  const signedIn = (req) => {
    const s = auth.read(readCookie(req.headers.cookie, COOKIE));
    if (s?.who === 'owner' && password && s.version === version) return true;
    return !password && LOOPBACK(remoteOf(req)) && !(req.headers['x-forwarded-for'] && !trustProxy);
  };
  const publicUrl = (req) => {
    if (env.TAILGATE_PUBLIC_URL) return env.TAILGATE_PUBLIC_URL.replace(/\/+$/, '');
    const proto = trustProxy && req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0].trim() : req.socket.encrypted ? 'https' : 'http';
    return `${proto}://${req.headers.host}`;
  };
  async function readBody(req, max = 300000) {
    const chunks = [];
    let total = 0;
    for await (const c of req) { total += c.length; if (total > max) throw new InputError('That\'s too big.'); chunks.push(c); }
    return Buffer.concat(chunks);
  }
  async function readJson(req) {
    const b = await readBody(req);
    try { return JSON.parse(b.toString('utf8') || '{}'); } catch { throw new InputError("The request isn't valid JSON."); }
  }

  const state = (req) => {
    const c = store.config;
    return {
      today: today(),
      docs: store.docs, clients: store.clients, items: store.items,
      settings: {
        business: c.business, currency: c.currency, locale: c.locale, taxRate: c.taxRate, taxLabel: c.taxLabel, termsDays: c.termsDays, quoteDays: c.quoteDays,
        paymentInstructions: c.paymentInstructions, footer: c.footer, nextInvoice: c.nextInvoice, nextQuote: c.nextQuote,
        hasStripe: Boolean(stripeKey()), stripeFromServer: Boolean(env.TAILGATE_STRIPE_KEY), stripeTest: /^(sk|rk)_test_/.test(stripeKey()),
      },
      publicUrl: publicUrl(req),
      setup: { passwordSet: Boolean(password) },
    };
  };

  /** Records a card payment once Stripe confirms it. */
  async function confirmCard(d, sessionId) {
    const s = await getCheckout(stripe(), sessionId);
    if (!s.paid) return { kind: 'info', text: 'The card payment didn\'t go through. You can try again.' };
    if (s.invoiceId !== d.id || s.currency !== store.config.currency) throw new StripeError('That payment is for something else.');
    const due = totals(d).due;
    if (d.payments.some((p) => p.ref === s.id)) return { kind: 'ok', text: 'Thank you. Your payment was received.' };
    if (due <= 0) return { kind: 'ok', text: 'Thank you. This invoice is paid.' };
    store.addPayment(d.id, { amount: Math.min(s.amount, due), method: 'card', ref: s.id }, today());
    return { kind: 'ok', text: 'Thank you. Your payment was received.' };
  }

  async function customerPage(req, res, url, token, action) {
    const d = store.byToken(token);
    if (!d) return html(res, 404, notFoundPage());
    const canPay = Boolean(stripeKey()) && d.kind === 'invoice';
    if (req.method === 'GET' && !action) {
      let message = null;
      const paid = url.searchParams.get('paid');
      if (paid && d.kind === 'invoice') {
        try { message = await confirmCard(d, paid); } catch (e) { message = { kind: 'bad', text: e instanceof StripeError ? e.message : 'Something went wrong checking the payment.' }; if (!(e instanceof StripeError)) log(e); }
      }
      if (url.searchParams.get('accepted')) message = { kind: 'ok', text: 'Thank you. The quote is accepted, and we\'ll be in touch.' };
      if (url.searchParams.get('declined')) message = { kind: 'info', text: 'The quote is declined. Thanks for letting us know.' };
      if (!d.viewedAt && !signedIn(req)) { d.viewedAt = store.iso(); store.save(); }
      return html(res, 200, docPage(d, store.config, { today: today(), canPay, message }));
    }
    if (req.method !== 'POST') { res.writeHead(405, { Allow: 'GET, POST' }); return res.end(); }
    if (!pageLimit.take(remoteOf(req))) return html(res, 429, notFoundPage().replace('This link doesn\'t work', 'Too many tries. Wait a few minutes.'));
    const body = new URLSearchParams((await readBody(req, 5000)).toString('utf8'));
    const back = `/d/${d.token}`;
    if (action === 'accept' && d.kind === 'quote' && d.status === 'sent') {
      store.setQuoteStatus(d.id, 'accepted', String(body.get('name') ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'the customer');
      return redirect(res, `${back}?accepted=1`, 303);
    }
    if (action === 'decline' && d.kind === 'quote' && d.status === 'sent') { store.setQuoteStatus(d.id, 'declined', 'the customer'); return redirect(res, `${back}?declined=1`, 303); }
    if (action === 'pay' && canPay && d.status === 'sent') {
      const due = totals(d).due;
      if (due <= 0) return redirect(res, back, 303);
      try {
        const base = publicUrl(req);
        const s = await createCheckout(stripe(), { amount: due, currency: store.config.currency, invoice: d, business: store.config.business.name, email: d.client.email, successUrl: `${base}${back}?paid={CHECKOUT_SESSION_ID}`, cancelUrl: `${base}${back}` });
        return redirect(res, s.url, 303);
      } catch (e) {
        if (!(e instanceof StripeError)) log(e);
        return html(res, 502, docPage(d, store.config, { today: today(), canPay, message: { kind: 'bad', text: 'Card payments aren\'t working right now. Please try again later, or pay by bank transfer.' } }));
      }
    }
    return redirect(res, back, 303);
  }

  async function routes(req, res, url) {
    const method = req.method;
    const route = url.pathname.replace(/\/+$/, '');
    let m;
    if ((m = route.match(/^\/d\/([A-Za-z0-9_-]{20,40})(?:\/(accept|decline|pay))?$/))) return customerPage(req, res, url, m[1], m[2]);
    if (!route.startsWith('/api/')) return false;

    if (route === '/api/login' && method === 'POST') {
      if (req.headers['x-tailgate'] !== '1') return send(res, 403, { error: 'Sign in from the app.' });
      if (!loginLimit.take(remoteOf(req))) return send(res, 429, { error: 'Too many tries. Wait 15 minutes and try again.' });
      const b = await readJson(req);
      if (!password || !sameText(String(b.password ?? ''), password)) return send(res, 401, { error: password ? 'That password isn\'t right.' : 'Set TAILGATE_PASSWORD to sign in from another device.' });
      return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(auth.make('owner', version), { secure: trustProxy || req.socket.encrypted, days: 60 }) });
    }
    if (route === '/api/logout' && method === 'POST') return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', {}) });
    if (!signedIn(req)) return send(res, 401, { error: 'Please sign in.', passwordSet: Boolean(password) });
    if (method !== 'GET' && req.headers['x-tailgate'] !== '1') return send(res, 403, { error: 'Changes must come from the app.' });

    const ok = (status = 200, extra = {}) => send(res, status, { ...state(req), ...extra });
    if (route === '/api/state' && method === 'GET') return ok();
    if (route === '/api/settings' && method === 'PUT') { store.setSettings(await readJson(req)); return ok(); }
    if (route === '/api/export.csv' && method === 'GET') {
      const from = url.searchParams.get('from') || '';
      const to = url.searchParams.get('to') || '';
      for (const v of [from, to]) if (v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new InputError('Use dates like 2027-03-01.');
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="invoices${from ? `-${from}` : ''}${to ? `-to-${to}` : ''}.csv"`, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return res.end('\ufeff' + invoicesCsv(store.docs, { from, to, currency: store.config.currency, plain: plainAmount }));
    }

    if (route === '/api/docs' && method === 'POST') { const d = store.addDoc(await readJson(req), today()); return ok(201, { id: d.id }); }
    if ((m = route.match(new RegExp(`^/api/docs/${ID}$`)))) {
      if (method === 'PUT') { store.updateDoc(m[1], await readJson(req)); return ok(); }
      if (method === 'DELETE') { store.deleteDoc(m[1]); return ok(); }
    }
    if ((m = route.match(new RegExp(`^/api/docs/${ID}/(send|accept|decline|invoice|void|copy|payments)$`))) && method === 'POST') {
      const [, id, what] = m;
      if (what === 'send') { const d = store.markSent(id); return ok(200, { link: `${publicUrl(req)}/d/${d.token}` }); }
      if (what === 'accept' || what === 'decline') { store.setQuoteStatus(id, what === 'accept' ? 'accepted' : 'declined'); return ok(); }
      if (what === 'invoice') { const inv = store.invoiceFromQuote(id, today()); return ok(201, { id: inv.id }); }
      if (what === 'void') { store.voidDoc(id); return ok(); }
      if (what === 'copy') { const d = store.copyDoc(id, today()); return ok(201, { id: d.id }); }
      if (what === 'payments') { store.addPayment(id, await readJson(req), today()); return ok(); }
    }
    if ((m = route.match(new RegExp(`^/api/docs/${ID}/payments/${ID}$`))) && method === 'DELETE') { store.removePayment(m[1], m[2]); return ok(); }

    for (const [kind, add, update, del] of [['clients', 'addClient', 'updateClient', 'deleteClient'], ['items', 'addItem', 'updateItem', 'deleteItem']]) {
      if (route === `/api/${kind}` && method === 'POST') { const x = store[add](await readJson(req)); return ok(201, { id: x.id }); }
      if ((m = route.match(new RegExp(`^/api/${kind}/${ID}$`)))) {
        if (method === 'PUT') { store[update](m[1], await readJson(req)); return ok(); }
        if (method === 'DELETE') { store[del](m[1]); return ok(); }
      }
    }
    return send(res, 404, { error: 'Not found.' });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/health') return send(res, 200, { ok: true });
      if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/d/')) { if ((await routes(req, res, url)) !== false) return; }
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
      if (url.pathname === '/' || url.pathname === '/app') return redirect(res, '/app/');
      const file = staticFile(url.pathname);
      if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Not found.'); }
      const headers = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
      if (file.endsWith('.html')) headers['Content-Security-Policy'] = CSP;
      res.writeHead(200, headers);
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(file).pipe(res);
    } catch (e) {
      const status = e instanceof InputError || e instanceof StripeError ? 400 : 500;
      if (status === 500) log(e);
      if (res.headersSent) return res.end();
      send(res, status, { error: status === 500 ? 'Something went wrong.' : e.message });
    }
  });
  Object.assign(server, { store, password });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8080;
  let server;
  try { server = createServer(); } catch (e) { console.error(e.message); process.exit(1); }
  server.listen(port, process.env.HOST || '127.0.0.1', () => {
    console.log(`Tailgate is running at http://localhost:${port}/app/`);
    if (!server.password) console.log('  No TAILGATE_PASSWORD set, so it only works from this computer, and customers can\'t open your links.');
  });
  process.on('SIGTERM', () => process.exit(0));
  process.on('SIGINT', () => process.exit(0));
}
