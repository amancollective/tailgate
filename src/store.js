// Tailgate's data, kept in the data folder:
//   config.json    your business details, settings and Stripe key (readable by its owner only)
//   tailgate.json  quotes, invoices, clients and saved items
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseQty, totals, validCurrency, addDays, minorDigits } from './money.js';

export class InputError extends Error {}
const newId = () => crypto.randomBytes(6).toString('hex');
const newToken = () => crypto.randomBytes(18).toString('base64url');
const line = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const text = (v, max) => String(v ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const email = (v) => {
  const e = line(v, 200);
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new InputError('That email address doesn\'t look right.');
  return e;
};
const money = (v, label) => {
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 0 || n > 1e12) throw new InputError(`${label} needs to be an amount of 0 or more.`);
  return n;
};
const rate = (v) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw new InputError('The tax rate is a percentage from 0 to 100.');
  return Math.round(n * 1000) / 1000;
};

function writeJson(file, data, mode) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), mode ? { mode } : undefined);
  fs.renameSync(tmp, file);
}
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; }
}

export const DEFAULTS = {
  business: { name: '', address: '', phone: '', email: '', taxNumber: '' },
  currency: 'USD', locale: 'en-US', taxRate: 0, taxLabel: 'Sales tax', termsDays: 14, quoteDays: 30,
  paymentInstructions: '', footer: '', stripeKey: '', nextInvoice: 1001, nextQuote: 1001,
};
export const QUOTE_STATUSES = ['draft', 'sent', 'accepted', 'declined', 'invoiced'];
export const INVOICE_STATUSES = ['draft', 'sent', 'paid', 'void'];
export const METHODS = ['card', 'bank', 'cash', 'check', 'other'];

export class Store {
  constructor(dir, { now = () => Date.now() } = {}) {
    this.dir = dir;
    this.now = now;
    fs.mkdirSync(dir, { recursive: true });
    this.configFile = path.join(dir, 'config.json');
    this.dataFile = path.join(dir, 'tailgate.json');
    const c = readJson(this.configFile, {});
    this.config = { ...DEFAULTS, ...c, business: { ...DEFAULTS.business, ...c.business } };
    const d = readJson(this.dataFile, {});
    this.docs = d.docs ?? [];
    this.clients = d.clients ?? [];
    this.items = d.items ?? [];
  }
  iso(t = this.now()) { return new Date(t).toISOString(); }
  saveConfig() { writeJson(this.configFile, this.config, 0o600); }
  save() { writeJson(this.dataFile, { docs: this.docs, clients: this.clients, items: this.items }); }

  /* ----- settings ----- */
  setSettings(input = {}, today) {
    const c = this.config;
    if (input.business) {
      const b = input.business;
      for (const [k, max] of [['name', 120], ['phone', 40], ['taxNumber', 60]]) if (b[k] !== undefined) c.business[k] = line(b[k], max);
      if (b.address !== undefined) c.business.address = text(b.address, 300);
      if (b.email !== undefined) c.business.email = email(b.email);
    }
    if (input.currency !== undefined) {
      const cur = String(input.currency).toUpperCase();
      if (!validCurrency(cur)) throw new InputError('Choose a currency such as USD, GBP or AUD.');
      if (cur !== c.currency && minorDigits(cur) !== minorDigits(c.currency) && (this.docs.length || this.items.length)) throw new InputError('Saved amounts use your current currency\'s cents, so it can only change to a currency with the same number of decimal places.');
      c.currency = cur;
    }
    if (input.locale !== undefined) {
      try { new Intl.NumberFormat(String(input.locale)); } catch { throw new InputError('Choose a number style from the list.'); }
      c.locale = line(input.locale, 20) || 'en-US';
    }
    if (input.taxRate !== undefined) c.taxRate = rate(input.taxRate);
    if (input.taxLabel !== undefined) c.taxLabel = line(input.taxLabel, 30) || 'Tax';
    for (const [k, label] of [['termsDays', 'Payment terms'], ['quoteDays', 'Quotes valid for']]) {
      if (input[k] === undefined) continue;
      const n = Number(input[k]);
      if (!Number.isInteger(n) || n < 0 || n > 365) throw new InputError(`${label} needs a whole number of days from 0 to 365.`);
      c[k] = n;
    }
    if (input.paymentInstructions !== undefined) c.paymentInstructions = text(input.paymentInstructions, 1000);
    if (input.footer !== undefined) c.footer = text(input.footer, 500);
    if (input.stripeKey !== undefined) {
      const k = String(input.stripeKey ?? '').trim();
      if (k && !/^(sk|rk)_(test|live)_[A-Za-z0-9]{10,200}$/.test(k)) throw new InputError('Paste a Stripe secret or restricted key. It starts with sk_ or rk_.');
      c.stripeKey = k;
    }
    for (const [k, label] of [['nextInvoice', 'The next invoice number'], ['nextQuote', 'The next quote number']]) {
      if (input[k] === undefined) continue;
      const n = Number(input[k]);
      if (!Number.isInteger(n) || n < 1 || n > 99999999) throw new InputError(`${label} needs to be a whole number.`);
      c[k] = n;
    }
    this.saveConfig();
  }

  /* ----- clients and items ----- */
  applyClient(c, input) {
    if (input.name !== undefined) { c.name = line(input.name, 120); if (!c.name) throw new InputError('Give the client a name.'); }
    if (input.email !== undefined) c.email = email(input.email);
    if (input.phone !== undefined) c.phone = line(input.phone, 40);
    if (input.address !== undefined) c.address = text(input.address, 300);
  }
  addClient(input = {}) {
    if (this.clients.length >= 20000) throw new InputError('Tailgate holds up to 20,000 clients.');
    const c = { id: newId(), name: '', email: '', phone: '', address: '' };
    this.applyClient(c, { name: input.name ?? '', ...input });
    this.clients.push(c);
    this.save();
    return c;
  }
  updateClient(id, input = {}) {
    const c = this.clients.find((x) => x.id === id);
    if (!c) throw new InputError('That client isn\'t here any more.');
    const before = { ...c };
    try { this.applyClient(c, input); } catch (e) { Object.assign(c, before); throw e; }
    this.save();
    return c;
  }
  deleteClient(id) { this.clients = this.clients.filter((x) => x.id !== id); this.save(); }

  applyItem(it, input) {
    if (input.name !== undefined) { it.name = line(input.name, 200); if (!it.name) throw new InputError('Give the item a name, such as Labour or Call-out.'); }
    if (input.unit !== undefined) it.unit = line(input.unit, 12);
    if (input.price !== undefined) it.price = money(input.price, 'The price');
    if (input.taxable !== undefined) it.taxable = Boolean(input.taxable);
  }
  addItem(input = {}) {
    if (this.items.length >= 500) throw new InputError('Tailgate holds up to 500 saved items.');
    const it = { id: newId(), name: '', unit: '', price: 0, taxable: true };
    this.applyItem(it, { name: input.name ?? '', ...input });
    this.items.push(it);
    this.save();
    return it;
  }
  updateItem(id, input = {}) {
    const it = this.items.find((x) => x.id === id);
    if (!it) throw new InputError('That item isn\'t here any more.');
    const before = { ...it };
    try { this.applyItem(it, input); } catch (e) { Object.assign(it, before); throw e; }
    this.save();
    return it;
  }
  deleteItem(id) { this.items = this.items.filter((x) => x.id !== id); this.save(); }

  /* ----- quotes and invoices ----- */
  doc(id) {
    const d = this.docs.find((x) => x.id === id);
    if (!d) throw new InputError('That quote or invoice isn\'t here any more.');
    return d;
  }
  byToken(token) { return this.docs.find((x) => x.token && x.token === token && x.status !== 'draft') ?? null; }
  locked(d) { return (d.kind === 'invoice' && ['paid', 'void'].includes(d.status)) || (d.kind === 'quote' && ['accepted', 'invoiced'].includes(d.status)); }

  applyDoc(d, input) {
    if (input.client !== undefined) {
      const c = input.client ?? {};
      d.client = { name: line(c.name, 120), email: email(c.email), phone: line(c.phone, 40), address: text(c.address, 300) };
    }
    if (input.title !== undefined) d.title = line(input.title, 120);
    if (input.siteAddress !== undefined) d.siteAddress = text(input.siteAddress, 300);
    for (const k of ['issueDate', 'dueDate']) {
      if (input[k] === undefined) continue;
      if (input[k] && !isDate(String(input[k]))) throw new InputError('Use a date like 2027-03-14.');
      d[k] = input[k] || null;
    }
    if (input.lines !== undefined) {
      if (!Array.isArray(input.lines) || input.lines.length > 100) throw new InputError('A quote or invoice can have up to 100 lines.');
      d.lines = input.lines.map((l) => {
        const qty = parseQty(l?.qty);
        if (qty === null) throw new InputError('Each line needs a quantity, such as 1 or 2.5.');
        return { desc: text(l?.desc, 500), qty, unit: line(l?.unit, 12), price: money(l?.price, 'Each line\'s price'), taxable: l?.taxable !== false };
      }).filter((l) => l.desc || l.price);
    }
    if (input.discount !== undefined) d.discount = money(input.discount, 'The discount');
    if (input.taxRate !== undefined) d.taxRate = rate(input.taxRate);
    if (input.notes !== undefined) d.notes = text(input.notes, 2000);
    const t = totals(d);
    if (t.total > 1e12) throw new InputError('That total is too big.');
  }

  addDoc(input = {}, today) {
    const kind = input.kind === 'quote' ? 'quote' : 'invoice';
    if (this.docs.length >= 50000) throw new InputError('Tailgate holds up to 50,000 quotes and invoices.');
    const c = this.config;
    const key = kind === 'quote' ? 'nextQuote' : 'nextInvoice';
    let n = c[key];
    while (this.docs.some((x) => x.kind === kind && x.number === String(n))) n++;
    const d = {
      id: newId(), kind, number: String(n), status: 'draft', token: newToken(),
      client: { name: '', email: '', phone: '', address: '' }, title: '', siteAddress: '',
      issueDate: today, dueDate: addDays(today, kind === 'quote' ? c.quoteDays : c.termsDays),
      lines: [], discount: 0, taxRate: c.taxRate, taxLabel: c.taxLabel, notes: '', payments: [],
      fromQuote: null, invoiceId: null, sentAt: null, viewedAt: null, acceptedAt: null, declinedAt: null, paidAt: null, voidedAt: null,
      createdAt: this.iso(), updatedAt: this.iso(),
    };
    const { kind: _k, ...rest } = input;
    this.applyDoc(d, rest);
    c[key] = n + 1;
    this.saveConfig();
    this.docs.push(d);
    this.save();
    return d;
  }

  updateDoc(id, input = {}) {
    const d = this.doc(id);
    if (this.locked(d)) throw new InputError(d.kind === 'invoice' ? `Invoice ${d.number} is ${d.status}, so it can't be changed.` : `Quote ${d.number} was accepted, so it can't be changed. Change the invoice instead.`);
    const before = JSON.parse(JSON.stringify(d));
    try { this.applyDoc(d, input); } catch (e) { Object.assign(d, before); throw e; }
    d.updatedAt = this.iso();
    this.save();
    return d;
  }

  deleteDoc(id) {
    const d = this.doc(id);
    if (d.status !== 'draft') throw new InputError(d.kind === 'invoice' ? 'Only drafts can be deleted. Void a sent invoice instead, so your numbers stay in order.' : 'Only drafts can be deleted. Mark the quote declined instead.');
    this.docs = this.docs.filter((x) => x !== d);
    this.save();
  }

  /** Marks it as sent, so the customer's link works. */
  markSent(id) {
    const d = this.doc(id);
    if (!d.client.name) throw new InputError('Add who it\'s for first.');
    if (!d.lines.length) throw new InputError('Add at least one line first.');
    if (d.status === 'draft') { d.status = 'sent'; d.sentAt = this.iso(); }
    else if (!['sent'].includes(d.status) && !(d.kind === 'quote' && d.status === 'declined')) throw new InputError('This one has already been dealt with.');
    if (d.kind === 'quote' && d.status === 'declined') { d.status = 'sent'; d.declinedAt = null; }
    d.updatedAt = this.iso();
    this.save();
    return d;
  }

  setQuoteStatus(id, status, by = 'you') {
    const d = this.doc(id);
    if (d.kind !== 'quote') throw new InputError('Only quotes can be accepted or declined.');
    if (!['accepted', 'declined'].includes(status)) throw new InputError('A quote is accepted or declined.');
    if (d.status === 'invoiced') throw new InputError('This quote is already an invoice.');
    if (d.status === 'draft') throw new InputError('Send the quote first.');
    if (d.status === status) return d;
    d.status = status;
    if (status === 'accepted') { d.acceptedAt = this.iso(); d.acceptedBy = by; d.declinedAt = null; } else { d.declinedAt = this.iso(); d.acceptedAt = null; }
    d.updatedAt = this.iso();
    this.save();
    return d;
  }

  /** Makes an invoice from a quote, with the same lines. */
  invoiceFromQuote(id, today) {
    const q = this.doc(id);
    if (q.kind !== 'quote') throw new InputError('That isn\'t a quote.');
    if (q.invoiceId) return this.doc(q.invoiceId);
    const inv = this.addDoc({ kind: 'invoice', client: q.client, title: q.title, siteAddress: q.siteAddress, lines: q.lines, discount: q.discount, taxRate: q.taxRate, notes: '' }, today);
    inv.fromQuote = q.id;
    inv.taxLabel = q.taxLabel;
    q.invoiceId = inv.id;
    q.status = 'invoiced';
    if (!q.acceptedAt) q.acceptedAt = this.iso();
    q.updatedAt = this.iso();
    this.save();
    return inv;
  }

  addPayment(id, { amount, method = 'other', date, ref = '' }, today) {
    const d = this.doc(id);
    if (d.kind !== 'invoice') throw new InputError('Payments go on invoices.');
    if (d.status === 'void') throw new InputError('This invoice was voided.');
    if (d.status === 'draft') throw new InputError('Send the invoice first, or mark it sent.');
    const t = totals(d);
    const amt = amount === undefined ? t.due : money(amount, 'The payment');
    if (amt <= 0) throw new InputError(t.due <= 0 ? 'This invoice is already paid.' : 'The payment needs to be more than 0.');
    if (amt > t.due) throw new InputError('That\'s more than what\'s still owed.');
    if (!METHODS.includes(method)) throw new InputError('Choose how it was paid.');
    if (date && !isDate(String(date))) throw new InputError('Use a date like 2027-03-14.');
    if (ref && d.payments.some((p) => p.ref === ref)) return d; // the same card payment, seen twice
    d.payments.push({ id: newId(), amount: amt, method, date: date || today, ref: line(ref, 120), at: this.iso() });
    if (totals(d).due <= 0) { d.status = 'paid'; d.paidAt = this.iso(); }
    d.updatedAt = this.iso();
    this.save();
    return d;
  }

  removePayment(id, pid) {
    const d = this.doc(id);
    if (d.status === 'void') throw new InputError('This invoice was voided.');
    d.payments = d.payments.filter((p) => p.id !== pid);
    if (d.status === 'paid' && totals(d).due > 0) { d.status = 'sent'; d.paidAt = null; }
    d.updatedAt = this.iso();
    this.save();
    return d;
  }

  voidDoc(id) {
    const d = this.doc(id);
    if (d.kind !== 'invoice') throw new InputError('Only invoices can be voided.');
    if (d.payments.length) throw new InputError('This invoice has payments. Remove them first if they were a mistake.');
    if (d.status === 'draft') throw new InputError('This is still a draft: delete it instead.');
    d.status = 'void';
    d.voidedAt = this.iso();
    d.updatedAt = this.iso();
    this.save();
    return d;
  }

  copyDoc(id, today) {
    const d = this.doc(id);
    return this.addDoc({ kind: d.kind, client: d.client, title: d.title, siteAddress: d.siteAddress, lines: d.lines, discount: d.discount, taxRate: d.taxRate, notes: d.notes }, today);
  }
}

/** Invoices as a CSV file for your accountant. */
export function invoicesCsv(docs, { from, to, currency, plain }) {
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`; // so a spreadsheet doesn't run it as a formula
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [['Date', 'Invoice', 'Client', 'Job', 'Status', 'Subtotal', 'Discount', 'Tax', 'Total', 'Paid', 'Still owed', 'Paid on', 'Currency']];
  for (const d of docs.filter((x) => x.kind === 'invoice' && x.status !== 'draft' && (!from || x.issueDate >= from) && (!to || x.issueDate <= to)).sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.number.localeCompare(b.number, undefined, { numeric: true }))) {
    const t = totals(d);
    const v = d.status === 'void';
    rows.push([d.issueDate, d.number, d.client.name, d.title, d.status, plain(v ? 0 : t.subtotal, currency), plain(v ? 0 : t.discount, currency), plain(v ? 0 : t.tax, currency), plain(v ? 0 : t.total, currency), plain(t.paid, currency), plain(v ? 0 : t.due, currency), d.paidAt ? d.paidAt.slice(0, 10) : '', currency]);
  }
  return rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
