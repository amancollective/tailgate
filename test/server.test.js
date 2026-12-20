import { test } from 'node:test';
import assert from 'node:assert/strict';
import { start, fakeStripe } from './helpers.js';
import { staticFile } from '../server.mjs';

const KEY = 'sk_test_1234567890abcdef';
const LINES = [{ desc: 'Labour', qty: 6, unit: 'h', price: 6500 }, { desc: '15 mm copper pipe', qty: 4, price: 1200 }, { desc: 'Call-out fee', qty: 1, price: 6000 }];
const CLIENT = { name: 'Priya Patel', email: 'priya@example.com', phone: '555 0100', address: '14 Elm Rd' };

test('a password protects the app, but not the customer\'s page', async () => {
  const s = await start({ env: { TAILGATE_PASSWORD: 'long enough password' } });
  assert.equal((await s.api('GET', '/api/state')).status, 401);
  assert.equal((await s.api('POST', '/api/login', { password: 'nope' })).status, 401);
  assert.equal((await s.api('POST', '/api/login', { password: 'long enough password' })).status, 200);
  assert.equal((await s.api('GET', '/api/state')).status, 200);
  assert.equal((await s.api('POST', '/api/docs', {}, { 'X-Tailgate': '' })).status, 403);
  assert.equal((await s.visit('GET', '/d/' + 'x'.repeat(24))).status, 404);
  await s.close();
});

test('an invoice from start to paid, with the numbers right', async () => {
  const s = await start({ env: { TAILGATE_PASSWORD: 'long enough password' } });
  await s.api('POST', '/api/login', { password: 'long enough password' });
  await s.api('PUT', '/api/settings', { taxRate: 8, taxLabel: 'Sales tax', termsDays: 7, business: { name: 'Ortiz Plumbing', phone: '555 0199' }, paymentInstructions: 'Bank: First Local\nAccount: 12345678' });
  let r = await s.api('POST', '/api/docs', { kind: 'invoice', client: CLIENT, title: 'Patel kitchen', lines: LINES });
  assert.equal(r.status, 201);
  const id = r.data.id;
  let d = r.data.docs.find((x) => x.id === id);
  assert.equal(d.number, '1001');
  assert.equal(d.status, 'draft');
  assert.equal(d.issueDate, '2027-03-10');
  assert.equal(d.dueDate, '2027-03-17', 'due after the payment terms');
  assert.equal(d.taxRate, 8);
  assert.equal(r.data.settings.nextInvoice, 1002);
  assert.equal((await s.visit('GET', `/d/${d.token}`)).status, 404, 'a draft has no customer page yet');
  r = await s.api('POST', `/api/docs/${id}/send`);
  assert.match(r.data.link, new RegExp(`/d/${d.token}$`));
  let page = await s.visit('GET', `/d/${d.token}`);
  assert.equal(page.status, 200);
  assert.match(page.text, /Invoice 1001 from Ortiz Plumbing/);
  assert.match(page.text, /\$537\.84/);
  assert.match(page.text, /Sales tax 8%/);
  assert.match(page.text, /Bank: First Local<br>Account: 12345678/);
  assert.doesNotMatch(page.text, /by card/, 'no card button without Stripe');
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  assert.ok((await s.api('GET', '/api/state')).data.docs[0].viewedAt, 'the app knows the customer opened it');
  r = await s.api('POST', `/api/docs/${id}/payments`, { amount: 20000, method: 'bank' });
  d = r.data.docs[0];
  assert.equal(d.status, 'sent');
  assert.match((await s.api('POST', `/api/docs/${id}/payments`, { amount: 40000, method: 'bank' })).data.error, /more than what's still owed/);
  r = await s.api('POST', `/api/docs/${id}/payments`, { method: 'cash' });
  d = r.data.docs[0];
  assert.equal(d.status, 'paid');
  assert.deepEqual(d.payments.map((p) => p.amount), [20000, 33784]);
  assert.match((await s.api('PUT', `/api/docs/${id}`, { title: 'x' })).data.error, /is paid/);
  page = await s.visit('GET', `/d/${d.token}`);
  assert.match(page.text, /badge paid/);
  r = await s.api('DELETE', `/api/docs/${id}/payments/${d.payments[1].id}`);
  assert.equal(r.data.docs[0].status, 'sent', 'removing a payment reopens it');
  assert.match((await s.api('DELETE', `/api/docs/${id}`)).data.error, /Only drafts can be deleted/);
  await s.close();
});

test('the customer\'s page escapes what you type', async () => {
  const s = await start();
  const r = await s.api('POST', '/api/docs', { client: { name: '<script>alert(1)</script>' }, lines: [{ desc: '<img src=x onerror=alert(1)>', qty: 1, price: 100 }] });
  const d = r.data.docs[0];
  await s.api('POST', `/api/docs/${d.id}/send`);
  const page = await s.visit('GET', `/d/${d.token}`);
  assert.doesNotMatch(page.text, /<script>alert|<img src=x/);
  assert.match(page.text, /&lt;script&gt;alert/);
  await s.close();
});

test('a quote the customer accepts becomes an invoice in one tap', async () => {
  const s = await start();
  let r = await s.api('POST', '/api/docs', { kind: 'quote', client: CLIENT, title: 'Bathroom refit', lines: LINES, discount: 1000 });
  const q = r.data.docs[0];
  assert.equal(q.kind, 'quote');
  assert.equal(q.dueDate, '2027-04-09', 'valid for 30 days');
  assert.match((await s.api('POST', `/api/docs/${q.id}/accept`)).data.error, /Send the quote first/);
  await s.api('POST', `/api/docs/${q.id}/send`);
  let page = await s.visit('GET', `/d/${q.token}`);
  assert.match(page.text, /Accept this quote/);
  const res = await s.visit('POST', `/d/${q.token}/accept`, { name: 'Priya' });
  assert.equal(res.status, 303);
  assert.match(res.headers.get('location'), /accepted=1/);
  r = await s.api('GET', '/api/state');
  assert.equal(r.data.docs[0].status, 'accepted');
  assert.equal(r.data.docs[0].acceptedBy, 'Priya');
  page = await s.visit('GET', `/d/${q.token}?accepted=1`);
  assert.match(page.text, /quote is accepted/);
  assert.doesNotMatch(page.text, /Accept this quote/);
  r = await s.api('POST', `/api/docs/${q.id}/invoice`);
  const inv = r.data.docs.find((x) => x.id === r.data.id);
  assert.equal(inv.kind, 'invoice');
  assert.equal(inv.number, '1001');
  assert.equal(inv.fromQuote, q.id);
  assert.equal(inv.discount, 1000);
  assert.deepEqual(inv.lines.map((l) => l.desc), ['Labour', '15 mm copper pipe', 'Call-out fee']);
  assert.equal(r.data.docs.find((x) => x.id === q.id).status, 'invoiced');
  assert.equal((await s.api('POST', `/api/docs/${q.id}/invoice`)).data.id, inv.id, 'doing it twice gives the same invoice');
  await s.close();
});

test('card payments go through Stripe and are checked with Stripe before marking paid', async () => {
  const stripe = fakeStripe();
  const s = await start({ fetch: stripe.fetch, env: { TAILGATE_PUBLIC_URL: 'https://pay.ortiz.example' } });
  assert.match((await s.api('PUT', '/api/settings', { stripeKey: 'pk_test_abc' })).data.error, /starts with sk_ or rk_/);
  let r = await s.api('PUT', '/api/settings', { stripeKey: KEY });
  assert.equal(r.data.settings.hasStripe, true);
  assert.equal(r.data.settings.stripeTest, true);
  assert.ok(!JSON.stringify(r.data).includes(KEY), 'the key never goes back to the browser');
  r = await s.api('POST', '/api/docs', { client: CLIENT, title: 'Patel kitchen', lines: LINES, taxRate: 8 });
  const d = r.data.docs[0];
  await s.api('POST', `/api/docs/${d.id}/send`);
  let page = await s.visit('GET', `/d/${d.token}`);
  assert.match(page.text, /Pay \$537\.84 by card/);
  let res = await s.visit('POST', `/d/${d.token}/pay`, {});
  assert.equal(res.status, 303);
  const session = res.headers.get('location').split('/').pop();
  assert.equal(res.headers.get('location'), `https://checkout.stripe.com/c/pay/${session}`);
  const made = stripe.calls[0].body;
  assert.equal(made['line_items[0][price_data][unit_amount]'], '53784');
  assert.equal(made['line_items[0][price_data][currency]'], 'usd');
  assert.equal(made.success_url, `https://pay.ortiz.example/d/${d.token}?paid={CHECKOUT_SESSION_ID}`);
  assert.equal(made.customer_email, 'priya@example.com');
  // Coming back without paying changes nothing.
  page = await s.visit('GET', `/d/${d.token}?paid=${session}`);
  assert.match(page.text, /didn&#39;t go through/);
  assert.equal((await s.api('GET', '/api/state')).data.docs[0].status, 'sent');
  // A made-up session id is refused.
  page = await s.visit('GET', `/d/${d.token}?paid=cs_test_madeupmadeupmadeup`);
  assert.equal((await s.api('GET', '/api/state')).data.docs[0].status, 'sent');
  stripe.pay(session);
  page = await s.visit('GET', `/d/${d.token}?paid=${session}`);
  assert.match(page.text, /payment was received/);
  r = await s.api('GET', '/api/state');
  assert.equal(r.data.docs[0].status, 'paid');
  assert.deepEqual(r.data.docs[0].payments.map((p) => [p.amount, p.method, p.ref]), [[53784, 'card', session]]);
  await s.visit('GET', `/d/${d.token}?paid=${session}`);
  assert.equal((await s.api('GET', '/api/state')).data.docs[0].payments.length, 1, 'reloading the page doesn\'t pay twice');
  await s.close();
});

test('a Stripe session for another invoice can\'t pay this one', async () => {
  const stripe = fakeStripe();
  const s = await start({ fetch: stripe.fetch });
  await s.api('PUT', '/api/settings', { stripeKey: KEY });
  const a = (await s.api('POST', '/api/docs', { client: CLIENT, lines: [{ desc: 'Small job', qty: 1, price: 100 }] })).data.docs[0];
  const b = (await s.api('POST', '/api/docs', { client: CLIENT, lines: [{ desc: 'Big job', qty: 1, price: 900000 }] })).data.docs.find((x) => x.id !== a.id);
  await s.api('POST', `/api/docs/${a.id}/send`);
  await s.api('POST', `/api/docs/${b.id}/send`);
  const res = await s.visit('POST', `/d/${a.token}/pay`, {});
  const session = res.headers.get('location').split('/').pop();
  stripe.pay(session);
  const page = await s.visit('GET', `/d/${b.token}?paid=${session}`);
  assert.match(page.text, /for something else/);
  assert.equal((await s.api('GET', '/api/state')).data.docs.find((x) => x.id === b.id).status, 'sent');
  await s.close();
});

test('void, copy, delete drafts, clients, items and the CSV for your accountant', async () => {
  const s = await start();
  let r = await s.api('POST', '/api/clients', { name: 'Lee', email: 'not an email' });
  assert.match(r.data.error, /email address/);
  r = await s.api('POST', '/api/clients', { name: 'Lee', email: 'lee@example.com' });
  assert.equal(r.data.clients.length, 1);
  r = await s.api('POST', '/api/items', { name: 'Labour', unit: 'h', price: 6500 });
  assert.equal(r.data.items[0].price, 6500);
  assert.match((await s.api('POST', '/api/items', { name: 'Bad', price: -1 })).data.error, /0 or more/);
  const a = (await s.api('POST', '/api/docs', { client: { name: '=cmd|calc' }, title: 'Lee bathroom', lines: [{ desc: 'Work', qty: 1, price: 125000 }] })).data.docs[0];
  await s.api('POST', `/api/docs/${a.id}/send`);
  const b = (await s.api('POST', '/api/docs', { client: { name: 'Brown' }, lines: [{ desc: 'Service', qty: 1, price: 34000 }] })).data.docs[1];
  await s.api('POST', `/api/docs/${b.id}/send`);
  r = await s.api('POST', `/api/docs/${b.id}/void`);
  assert.equal(r.data.docs[1].status, 'void');
  r = await s.api('POST', `/api/docs/${a.id}/copy`);
  const copy = r.data.docs.find((x) => x.id === r.data.id);
  assert.equal(copy.status, 'draft');
  assert.equal(copy.number, '1003');
  r = await s.api('DELETE', `/api/docs/${copy.id}`);
  assert.equal(r.data.docs.length, 2);
  const csv = (await s.api('GET', '/api/export.csv?from=2027-03-01&to=2027-03-31')).data;
  const rows = csv.replace(/^\ufeff/, '').trim().split('\r\n');
  assert.equal(rows.length, 3);
  assert.equal(rows[1], `2027-03-10,1001,'=cmd|calc,Lee bathroom,sent,1250.00,0.00,0.00,1250.00,0.00,1250.00,,USD`);
  assert.match(rows[2], /^2027-03-10,1002,Brown,,void,0\.00,0\.00,0\.00,0\.00,0\.00,0\.00,,USD$/);
  await s.close();
});

test('changing to a currency with different cents is refused once there are amounts', async () => {
  const s = await start();
  assert.equal((await s.api('PUT', '/api/settings', { currency: 'GBP', locale: 'en-GB' })).status, 200);
  await s.api('POST', '/api/items', { name: 'Labour', price: 6500 });
  assert.match((await s.api('PUT', '/api/settings', { currency: 'JPY' })).data.error, /same number of decimal places/);
  assert.equal((await s.api('PUT', '/api/settings', { currency: 'EUR' })).status, 200);
  assert.match((await s.api('PUT', '/api/settings', { currency: 'XYZ1' })).data.error, /currency/);
  await s.close();
});

test('only the app\'s own files are served', () => {
  assert.ok(staticFile('/app/'));
  assert.equal(staticFile('/../server.mjs'), null);
  assert.equal(staticFile('/.git/config'), null);
});
