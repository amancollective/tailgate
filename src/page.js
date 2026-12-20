// The page your customer opens from the link you send: the quote or invoice, with a button
// to accept the quote or pay the invoice. It's plain HTML with no scripts, so it prints well.
import { totals, formatMoney, lineTotal, overdueDays } from './money.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const br = (s) => esc(s).replace(/\n/g, '<br>');

function niceDate(iso, locale) {
  if (!iso) return '';
  try { return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`)); } catch { return iso.slice(0, 10); }
}
const qtyText = (q) => (Number.isInteger(q) ? String(q) : String(q));

export function docPage(d, config, { today, canPay, message, base = '/' } = {}) {
  const cur = config.currency;
  const loc = config.locale;
  const m = (v) => formatMoney(v, cur, loc);
  const t = totals(d);
  const b = config.business;
  const isQuote = d.kind === 'quote';
  const name = `${isQuote ? 'Quote' : 'Invoice'} ${d.number}`;
  const late = overdueDays(d, today);
  let badge = '';
  if (d.status === 'paid') badge = '<span class="badge paid">Paid</span>';
  else if (d.status === 'void') badge = '<span class="badge void">Cancelled</span>';
  else if (late) badge = `<span class="badge late">Overdue by ${late} ${late === 1 ? 'day' : 'days'}</span>`;
  else if (d.status === 'accepted' || d.status === 'invoiced') badge = '<span class="badge paid">Accepted</span>';
  else if (d.status === 'declined') badge = '<span class="badge void">Declined</span>';

  const rows = d.lines.map((l) => `<tr><td>${br(l.desc)}</td><td class="n">${esc(qtyText(l.qty))}${l.unit ? ` ${esc(l.unit)}` : ''}</td><td class="n">${m(l.price)}</td><td class="n">${m(lineTotal(l))}</td></tr>`).join('');
  const taxRow = d.taxRate ? `<tr><th>${esc(d.taxLabel || 'Tax')} ${esc(String(d.taxRate))}%</th><td>${m(t.tax)}</td></tr>` : '';
  const discRow = t.discount ? `<tr><th>Discount</th><td>-${m(t.discount)}</td></tr>` : '';
  const paidRow = !isQuote && t.paid && d.status !== 'void' ? `<tr><th>Paid</th><td>-${m(t.paid)}</td></tr><tr class="grand"><th>Still to pay</th><td>${m(t.due)}</td></tr>` : '';

  let actions = '';
  if (isQuote && d.status === 'sent') {
    actions = `<form method="post" action="${base}d/${esc(d.token)}/accept" class="act"><label>Your name <input name="name" maxlength="120" autocomplete="name"></label><button class="btn primary" type="submit">Accept this quote</button></form>
<form method="post" action="${base}d/${esc(d.token)}/decline" class="act small"><button class="btn" type="submit">Decline</button></form>`;
  } else if (!isQuote && d.status === 'sent' && t.due > 0) {
    const pay = canPay ? `<form method="post" action="${base}d/${esc(d.token)}/pay" class="act"><button class="btn primary" type="submit">Pay ${m(t.due)} by card</button></form>` : '';
    const bank = config.paymentInstructions ? `<div class="howto"><h2>${canPay ? 'Or pay by bank transfer' : 'How to pay'}</h2><p>${br(config.paymentInstructions)}</p><p>Please use <b>${esc(name)}</b> as the reference.</p></div>` : '';
    actions = pay + bank;
  }

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(name)}${b.name ? ` from ${esc(b.name)}` : ''}</title>
<link rel="stylesheet" href="${base}shared/page.css">
</head>
<body>
<main class="paper">
  ${message ? `<p class="note ${esc(message.kind)}" role="status">${esc(message.text)}</p>` : ''}
  <header class="head">
    <div class="from"><h1>${esc(b.name || 'Your tradesperson')}</h1><p>${br(b.address)}</p><p>${[b.phone, b.email].filter(Boolean).map(esc).join(' · ')}</p>${b.taxNumber ? `<p>${esc(b.taxNumber)}</p>` : ''}</div>
    <div class="what"><p class="kind">${isQuote ? 'Quote' : 'Invoice'}</p><p class="num">${esc(d.number)}</p>${badge}</div>
  </header>
  <section class="meta">
    <div><h2>For</h2><p><b>${esc(d.client.name)}</b></p><p>${br(d.client.address)}</p></div>
    <div><h2>${d.title ? 'Job' : ''}</h2><p><b>${esc(d.title)}</b></p><p>${br(d.siteAddress)}</p></div>
    <div><h2>Dates</h2><p>${isQuote ? 'Quoted' : 'Issued'} ${esc(niceDate(d.issueDate, loc))}</p>${d.dueDate ? `<p>${isQuote ? 'Valid until' : 'Due'} <b>${esc(niceDate(d.dueDate, loc))}</b></p>` : ''}</div>
  </section>
  <table class="lines"><thead><tr><th>Description</th><th class="n">Qty</th><th class="n">Price</th><th class="n">Amount</th></tr></thead><tbody>${rows}</tbody></table>
  <table class="sums"><tbody>
    <tr><th>Subtotal</th><td>${m(t.subtotal)}</td></tr>${discRow}${taxRow}
    <tr class="grand"><th>Total</th><td>${m(t.total)}</td></tr>${paidRow}
  </tbody></table>
  ${d.notes ? `<section class="notes"><h2>Notes</h2><p>${br(d.notes)}</p></section>` : ''}
  ${actions ? `<section class="actions">${actions}</section>` : ''}
  ${config.footer ? `<footer class="foot"><p>${br(config.footer)}</p></footer>` : ''}
  <p class="print">To keep a copy, use your browser's Print and choose Save as PDF.</p>
</main>
</body>
</html>`;
}

export function notFoundPage(base = '/') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Not found</title><link rel="stylesheet" href="${base}shared/page.css"></head><body><main class="paper"><h1>This link doesn't work</h1><p>It may have been mistyped, or the quote or invoice was withdrawn. Ask whoever sent it for a new link.</p></main></body></html>`;
}
