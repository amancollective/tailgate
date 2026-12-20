/* Tailgate's app: invoices, quotes, clients, saved items and settings, made for a phone.
   On GitHub Pages (or with #demo) it runs a demo with made-up jobs, and nothing is sent anywhere. */
(function () {
  'use strict';
  var M = window.TailgateMoney;
  var DEMO = location.hostname.endsWith('github.io') || location.protocol === 'file:' || location.hash.indexOf('demo') >= 0;
  var S = null;
  var view = 'invoices';
  var filters = { invoices: 'open', quotes: 'open' };
  var editing = null; // the doc being edited: a working copy
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else if (k === 'value') n.value = v;
      else if (k === 'checked' || k === 'disabled') n[k] = Boolean(v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) { if (c !== null && c !== undefined && c !== false) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return n;
  }
  function toast(text) {
    var t = $('toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { t.hidden = true; }, 3000);
  }
  var cur = function () { return S.settings.currency; };
  var money = function (v) { return M.formatMoney(v, cur(), S.settings.locale); };
  var plain = function (v) { return M.plainAmount(v, cur()); };
  var niceDate = function (iso) { try { return new Intl.DateTimeFormat(S.settings.locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso + 'T00:00:00Z')); } catch (e) { return iso; } };
  var firstName = function (n) { return String(n || '').trim().split(/\s+/)[0] || 'there'; };
  var docName = function (d) { return (d.kind === 'quote' ? 'Quote ' : 'Invoice ') + d.number; };

  /* ------------------------------------------------------------------ api */
  function api(method, path, body) {
    if (DEMO) return demo(method, path, body);
    var headers = { 'X-Tailgate': '1' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return fetch('../api/' + path, { method: method, headers: headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.status === 401 && path !== 'login') { showLogin(); throw new Error('Please sign in.'); }
        if (!res.ok) throw new Error(data.error || 'Something went wrong.');
        if (data.docs) S = data;
        return data;
      });
    });
  }

  /* ------------------------------------------------------------ the demo */
  var D = null;
  function demoToday() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  var demoN = 0;
  function demoId() { demoN++; return ('000000000000' + demoN.toString(16)).slice(-12); }
  function demoDoc(kind, number, o) {
    var t = demoToday();
    return Object.assign({ id: demoId(), kind: kind, number: String(number), status: 'draft', token: 'demo' + demoN, client: { name: '', email: '', phone: '', address: '' }, title: '', siteAddress: '', issueDate: t, dueDate: M.addDays(t, kind === 'quote' ? 30 : 7), lines: [], discount: 0, taxRate: 8, taxLabel: 'Sales tax', notes: '', payments: [], fromQuote: null, invoiceId: null, sentAt: null, viewedAt: null, acceptedAt: null, declinedAt: null, paidAt: null, voidedAt: null }, o);
  }
  function demoSeed() {
    var t = demoToday();
    var a = function (n) { return M.addDays(t, n); };
    var L = function (desc, qty, unit, price, taxable) { return { desc: desc, qty: qty, unit: unit, price: price, taxable: taxable !== false }; };
    D = {
      settings: { business: { name: 'Ortiz Plumbing', address: '22 Dock St, Springfield', phone: '555 0199', email: 'office@ortiz-plumbing.example', taxNumber: 'Lic. #PL-40213' }, currency: 'USD', locale: 'en-US', taxRate: 8, taxLabel: 'Sales tax', termsDays: 7, quoteDays: 30, paymentInstructions: 'Bank: First Local Bank\nAccount name: Ortiz Plumbing\nAccount number: 0000 1111', footer: 'Thanks for your business. Workmanship guaranteed for 12 months.', nextInvoice: 1043, nextQuote: 311, hasStripe: true, stripeFromServer: false, stripeTest: true },
      clients: [
        { id: demoId(), name: 'Priya Patel', email: 'priya@example.com', phone: '555 0100', address: '14 Elm Rd' },
        { id: demoId(), name: 'Tom Brown', email: '', phone: '555 0123', address: '3 Hill Ave' },
        { id: demoId(), name: 'Mei Nguyen', email: 'mei@example.com', phone: '', address: '8 River Ct' },
        { id: demoId(), name: 'Carlos Ortiz', email: '', phone: '555 0177', address: '41 Oak Ln' }
      ],
      items: [
        { id: demoId(), name: 'Labour', unit: 'h', price: 6500, taxable: true },
        { id: demoId(), name: 'Call-out fee', unit: '', price: 6000, taxable: true },
        { id: demoId(), name: '15 mm copper pipe', unit: 'm', price: 1200, taxable: true },
        { id: demoId(), name: 'Isolation valve', unit: '', price: 1800, taxable: true },
        { id: demoId(), name: 'Waste disposal', unit: '', price: 4500, taxable: false },
        { id: demoId(), name: 'Weekend labour', unit: 'h', price: 9500, taxable: true }
      ],
      docs: [
        demoDoc('invoice', 1042, { status: 'sent', sentAt: 'x', viewedAt: 'x', client: { name: 'Priya Patel', email: 'priya@example.com', phone: '555 0100', address: '14 Elm Rd' }, title: 'Patel kitchen', lines: [L('Labour', 6, 'h', 6500), L('15 mm copper pipe', 4, 'm', 1200), L('Call-out fee', 1, '', 6000)], issueDate: t, dueDate: a(7) }),
        demoDoc('invoice', 1041, { status: 'sent', sentAt: 'x', client: { name: 'Mei Nguyen', email: 'mei@example.com', phone: '', address: '8 River Ct' }, title: 'Nguyen radiators', lines: [L('Labour', 5, 'h', 6500), L('Radiator valve set', 3, '', 2400)], issueDate: a(-12), dueDate: a(-5) }),
        demoDoc('invoice', 1040, { status: 'paid', sentAt: 'x', paidAt: 'x', client: { name: 'Tom Brown', email: '', phone: '555 0123', address: '3 Hill Ave' }, title: 'Brown boiler service', lines: [L('Boiler service', 1, '', 14500), L('Call-out fee', 1, '', 6000)], issueDate: a(-9), dueDate: a(-2), payments: [{ id: demoId(), amount: 22140, method: 'card', date: a(-8), ref: '' }] }),
        demoDoc('quote', 310, { status: 'sent', sentAt: 'x', client: { name: 'Carlos Ortiz', email: '', phone: '555 0177', address: '41 Oak Ln' }, title: 'Ortiz loft bathroom', lines: [L('Labour', 24, 'h', 6500), L('Shower valve', 1, '', 18900), L('15 mm copper pipe', 12, 'm', 1200), L('Waste disposal', 1, '', 4500, false)], issueDate: a(-1), dueDate: a(29) }),
        demoDoc('quote', 309, { status: 'accepted', sentAt: 'x', acceptedAt: 'x', acceptedBy: 'Dana', client: { name: 'Dana Lee', email: '', phone: '555 0144', address: '5 Bay Rd' }, title: 'Lee bathroom refit', lines: [L('Labour', 60, 'h', 6500), L('Fixtures', 1, '', 96000)], issueDate: a(-6), dueDate: a(24) })
      ]
    };
  }
  function demoState() { return JSON.parse(JSON.stringify({ today: demoToday(), docs: D.docs, clients: D.clients, items: D.items, settings: D.settings, publicUrl: 'https://pay.ortiz-plumbing.example', setup: { passwordSet: true } })); }
  function demo(method, path, b) {
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        try {
          if (!D) demoSeed();
          var out = demoRoute(method, path, b || {}) || {};
          S = demoState();
          resolve(Object.assign({}, S, out));
        } catch (e) { reject(e); }
      }, 100);
    });
  }
  function demoRoute(method, path, b) {
    var m;
    var doc = function (id) { var d = D.docs.find(function (x) { return x.id === id; }); if (!d) throw new Error('That quote or invoice isn\'t here any more.'); return d; };
    if (path === 'state') return null;
    if (path === 'settings') { if (b.business) Object.assign(D.settings.business, b.business); var rest = Object.assign({}, b); delete rest.business; if (rest.stripeKey !== undefined) { D.settings.hasStripe = Boolean(rest.stripeKey); delete rest.stripeKey; } Object.assign(D.settings, rest); return null; }
    if (path === 'docs' && method === 'POST') {
      var key = b.kind === 'quote' ? 'nextQuote' : 'nextInvoice';
      var d = demoDoc(b.kind === 'quote' ? 'quote' : 'invoice', D.settings[key]++, { taxRate: D.settings.taxRate, dueDate: M.addDays(demoToday(), b.kind === 'quote' ? D.settings.quoteDays : D.settings.termsDays) });
      Object.assign(d, b, { kind: d.kind });
      D.docs.push(d);
      return { id: d.id };
    }
    if ((m = path.match(/^docs\/(\w+)$/))) {
      var dd = doc(m[1]);
      if (method === 'DELETE') { if (dd.status !== 'draft') throw new Error('Only drafts can be deleted.'); D.docs = D.docs.filter(function (x) { return x !== dd; }); return null; }
      if (dd.status === 'paid' || dd.status === 'void' || dd.status === 'accepted' || dd.status === 'invoiced') throw new Error('This one can\'t be changed any more.');
      Object.assign(dd, b);
      return null;
    }
    if ((m = path.match(/^docs\/(\w+)\/(\w+)$/))) {
      var x = doc(m[1]);
      var what = m[2];
      if (what === 'send') { if (!x.client.name) throw new Error('Add who it\'s for first.'); if (!x.lines.length) throw new Error('Add at least one line first.'); if (x.status === 'draft' || x.status === 'declined') x.status = 'sent'; return { link: 'https://pay.ortiz-plumbing.example/d/demo-link-' + x.number }; }
      if (what === 'accept' || what === 'decline') { if (x.status === 'draft') throw new Error('Send the quote first.'); x.status = what === 'accept' ? 'accepted' : 'declined'; return null; }
      if (what === 'invoice') { if (x.invoiceId) return { id: x.invoiceId }; var inv = demoDoc('invoice', D.settings.nextInvoice++, { client: x.client, title: x.title, siteAddress: x.siteAddress, lines: x.lines, discount: x.discount, taxRate: x.taxRate, fromQuote: x.id, dueDate: M.addDays(demoToday(), D.settings.termsDays) }); D.docs.push(inv); x.invoiceId = inv.id; x.status = 'invoiced'; return { id: inv.id }; }
      if (what === 'void') { if (x.payments.length) throw new Error('This invoice has payments.'); x.status = 'void'; return null; }
      if (what === 'copy') { var c = demoDoc(x.kind, D.settings[x.kind === 'quote' ? 'nextQuote' : 'nextInvoice']++, { client: x.client, title: x.title, lines: x.lines, discount: x.discount, taxRate: x.taxRate, notes: x.notes }); D.docs.push(c); return { id: c.id }; }
      if (what === 'payments') {
        if (x.status === 'draft') throw new Error('Send the invoice first, or mark it sent.');
        var due = M.totals(x).due;
        var amt = b.amount === undefined ? due : b.amount;
        if (amt > due) throw new Error('That\'s more than what\'s still owed.');
        if (amt <= 0) throw new Error('The payment needs to be more than 0.');
        x.payments.push({ id: demoId(), amount: amt, method: b.method || 'other', date: demoToday(), ref: '' });
        if (M.totals(x).due <= 0) x.status = 'paid';
        return null;
      }
    }
    if ((m = path.match(/^docs\/(\w+)\/payments\/(\w+)$/))) { var y = doc(m[1]); y.payments = y.payments.filter(function (p) { return p.id !== m[2]; }); if (y.status === 'paid' && M.totals(y).due > 0) y.status = 'sent'; return null; }
    if ((m = path.match(/^(clients|items)(?:\/(\w+))?$/))) {
      var list = D[m[1]];
      if (!String(b.name ?? 'x').trim()) throw new Error(m[1] === 'clients' ? 'Give the client a name.' : 'Give the item a name, such as Labour or Call-out.');
      if (method === 'POST') { var n = Object.assign({ id: demoId() }, m[1] === 'items' ? { unit: '', price: 0, taxable: true } : { email: '', phone: '', address: '' }, b); list.push(n); return { id: n.id }; }
      if (method === 'PUT') { Object.assign(list.find(function (i) { return i.id === m[2]; }), b); return null; }
      if (method === 'DELETE') { D[m[1]] = list.filter(function (i) { return i.id !== m[2]; }); return null; }
    }
    throw new Error('That isn\'t part of the demo.');
  }

  /* -------------------------------------------------------------- shell */
  function showLogin() { $('shell').hidden = true; $('login').hidden = false; $('login-password').focus(); }
  $('login-form').addEventListener('submit', function (e) {
    e.preventDefault();
    $('login-error').textContent = '';
    api('POST', 'login', { password: $('login-password').value }).then(function () { $('login-password').value = ''; return start(); }).catch(function (err) { $('login-error').textContent = err.message; });
  });

  function setView(v) {
    var parts = String(v || '').split('/');
    if (parts[0] === 'doc' && parts[1]) return openDoc(parts[1]);
    view = ['invoices', 'quotes', 'clients', 'items', 'settings'].indexOf(parts[0]) >= 0 ? parts[0] : 'invoices';
    editing = null;
    var section = view === 'invoices' || view === 'quotes' ? 'list' : view;
    document.querySelectorAll('.view').forEach(function (s) { s.hidden = s.id !== 'view-' + section; });
    document.querySelectorAll('.bottom a').forEach(function (a) { if (a.dataset.view === view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    render();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', function () { setView(location.hash.slice(1)); });
  function go(hash) { if (location.hash === '#' + hash) setView(hash); else location.hash = hash; }

  function render() {
    if (!S) return;
    $('biz-name').textContent = S.settings.business.name || '';
    if (view === 'invoices' || view === 'quotes') renderList();
    if (view === 'clients') renderClients();
    if (view === 'items') renderItems();
    if (view === 'settings') renderSettings();
  }

  /* -------------------------------------------------------------- lists */
  function statusOf(d) {
    if (d.kind === 'invoice' && d.status === 'sent' && M.overdueDays(d, S.today)) return 'overdue';
    return d.status;
  }
  var LABEL = { draft: 'Draft', sent: 'Sent', overdue: 'Overdue', paid: 'Paid', void: 'Void', accepted: 'Accepted', declined: 'Declined', invoiced: 'Invoiced' };
  var CHIPS = {
    invoices: [['open', 'To be paid'], ['overdue', 'Overdue'], ['draft', 'Drafts'], ['paid', 'Paid'], ['all', 'All']],
    quotes: [['open', 'Waiting'], ['accepted', 'Accepted'], ['draft', 'Drafts'], ['all', 'All']]
  };
  function matches(d, f) {
    var st = statusOf(d);
    if (f === 'all') return true;
    if (f === 'open') return d.kind === 'invoice' ? (st === 'sent' || st === 'overdue') : st === 'sent';
    return st === f;
  }
  function renderList() {
    var kind = view === 'quotes' ? 'quote' : 'invoice';
    var f = filters[view];
    $('list-title').textContent = kind === 'quote' ? 'Quotes' : 'Invoices';
    $('new-doc').textContent = kind === 'quote' ? 'New quote' : 'New invoice';
    var all = S.docs.filter(function (d) { return d.kind === kind; });
    if (kind === 'invoice') {
      var owed = 0, late = 0;
      all.forEach(function (d) { if (d.status === 'sent') { var due = M.totals(d).due; owed += due; if (M.overdueDays(d, S.today)) late += due; } });
      $('owed').replaceChildren(el('div', {}, [el('b', { text: money(owed) }), 'still to be paid']), el('div', { class: late ? 'late' : '' }, [el('b', { text: money(late) }), 'overdue']));
      $('owed').hidden = false;
    } else $('owed').hidden = true;
    $('chips').replaceChildren.apply($('chips'), CHIPS[view].map(function (c) {
      var n = all.filter(function (d) { return matches(d, c[0]); }).length;
      return el('button', { type: 'button', class: 'chip', 'aria-pressed': String(f === c[0]), text: c[1] + ' ' + n, onclick: function () { filters[view] = c[0]; renderList(); } });
    }));
    var q = $('search').value.trim().toLowerCase();
    var list = all.filter(function (d) { return matches(d, f); }).filter(function (d) { return !q || [d.number, d.client.name, d.title].join(' ').toLowerCase().indexOf(q) >= 0; })
      .sort(function (a, b) { return b.issueDate.localeCompare(a.issueDate) || b.number.localeCompare(a.number, undefined, { numeric: true }); });
    $('docs').replaceChildren.apply($('docs'), list.map(function (d) {
      var t = M.totals(d);
      var st = statusOf(d);
      var when = d.kind === 'invoice'
        ? (st === 'overdue' ? 'Due ' + niceDate(d.dueDate) + ', ' + M.overdueDays(d, S.today) + ' days ago' : st === 'paid' ? 'Paid' : st === 'sent' ? 'Due ' + niceDate(d.dueDate) : niceDate(d.issueDate))
        : (st === 'accepted' ? 'Accepted' + (d.acceptedBy && d.acceptedBy !== 'you' ? ' by ' + d.acceptedBy : '') : 'Valid until ' + niceDate(d.dueDate));
      return el('li', {}, [el('button', { type: 'button', class: 'doc', onclick: function () { go('doc/' + d.id); } }, [
        el('span', { class: 'who', text: (d.client.name || 'No name yet') }),
        el('span', { class: 'amt', text: money(d.status === 'sent' && d.kind === 'invoice' ? t.due : t.total) }),
        el('span', { class: 'line2', text: '#' + d.number + (d.title ? ' · ' + d.title : '') + ' · ' + when + (d.viewedAt && st === 'sent' ? ' · opened' : '') }),
        el('span', { class: 'badge b-' + st, text: LABEL[st] })
      ])]);
    }));
    $('docs-empty').hidden = list.length > 0;
    $('docs-empty').textContent = q ? 'Nothing matches that search.' : all.length ? 'Nothing here right now.' : (kind === 'quote' ? 'No quotes yet. Tap New quote to write one.' : 'No invoices yet. Tap New invoice to write one.');
  }
  $('search').addEventListener('input', renderList);
  $('new-doc').addEventListener('click', function () {
    api('POST', 'docs', { kind: view === 'quotes' ? 'quote' : 'invoice' }).then(function (r) { go('doc/' + r.id); }).catch(function (e) { toast(e.message); });
  });

  /* ------------------------------------------------------- one document */
  function openDoc(id) {
    var d = S && S.docs.find(function (x) { return x.id === id; });
    if (!d) { go('invoices'); return; }
    view = d.kind === 'quote' ? 'quotes' : 'invoices';
    editing = JSON.parse(JSON.stringify(d));
    document.querySelectorAll('.view').forEach(function (s) { s.hidden = s.id !== 'view-doc'; });
    document.querySelectorAll('.bottom a').forEach(function (a) { if (a.dataset.view === view) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    fillDoc();
    window.scrollTo(0, 0);
  }
  function locked(d) { return (d.kind === 'invoice' && (d.status === 'paid' || d.status === 'void')) || (d.kind === 'quote' && (d.status === 'accepted' || d.status === 'invoiced')); }

  function fillDoc() {
    var d = editing;
    var st = statusOf(d);
    $('doc-title').textContent = docName(d) + (d.title ? ': ' + d.title : '');
    $('doc-status').replaceChildren(el('span', { class: 'badge b-' + st, text: LABEL[st] }));
    var sub = [];
    if (d.viewedAt && d.status === 'sent') sub.push('The customer has opened it.');
    if (d.fromQuote) { var q = S.docs.find(function (x) { return x.id === d.fromQuote; }); if (q) sub.push('From quote ' + q.number + '.'); }
    if (d.invoiceId) { var inv = S.docs.find(function (x) { return x.id === d.invoiceId; }); if (inv) sub.push('Now invoice ' + inv.number + '.'); }
    if (locked(d)) sub.push(d.kind === 'invoice' ? 'It can\'t be changed now.' : 'It can\'t be changed now. Change the invoice instead.');
    $('doc-sub').textContent = sub.join(' ');
    $('c-name').value = d.client.name; $('c-phone').value = d.client.phone; $('c-email').value = d.client.email; $('c-address').value = d.client.address;
    $('d-title').value = d.title; $('d-site').value = d.siteAddress; $('d-issue').value = d.issueDate || ''; $('d-due').value = d.dueDate || '';
    $('due-label').firstChild.textContent = d.kind === 'quote' ? 'Valid until ' : 'Due ';
    $('d-discount').value = d.discount ? plain(d.discount) : '';
    $('d-tax').value = String(d.taxRate);
    $('tax-label').textContent = d.taxLabel || S.settings.taxLabel || 'Tax';
    $('d-notes').value = d.notes;
    $('doc-error').textContent = '';
    $('client-names').replaceChildren.apply($('client-names'), S.clients.map(function (c) { return el('option', { value: c.name }); }));
    $('saved-items').replaceChildren.apply($('saved-items'), S.items.map(function (it) {
      return el('button', { type: 'button', text: '+ ' + it.name + ' · ' + money(it.price) + (it.unit ? '/' + it.unit : ''), onclick: function () { readForm(); editing.lines.push({ desc: it.name, qty: 1, unit: it.unit, price: it.price, taxable: it.taxable }); drawLines(); } });
    }));
    $('saved-items').hidden = !S.items.length || locked(d);
    var dis = locked(d);
    $('doc-form').querySelectorAll('input, textarea, select, button').forEach(function (x) { x.disabled = dis; });
    $('save-doc').parentElement.hidden = dis;
    drawLines();
    drawActions();
    drawPayments();
  }

  function drawLines() {
    var d = editing;
    var dis = locked(d);
    $('lines').replaceChildren.apply($('lines'), d.lines.map(function (l, i) {
      var desc = el('input', { type: 'text', value: l.desc, maxlength: '500', 'aria-label': 'Line ' + (i + 1) + ' description', disabled: dis });
      var qty = el('input', { type: 'text', inputmode: 'decimal', value: String(l.qty), 'aria-label': 'Line ' + (i + 1) + ' quantity', disabled: dis });
      var unit = el('input', { type: 'text', value: l.unit || '', maxlength: '12', 'aria-label': 'Line ' + (i + 1) + ' unit', placeholder: 'h, m, each', disabled: dis });
      var price = el('input', { type: 'text', inputmode: 'decimal', value: plain(l.price), 'aria-label': 'Line ' + (i + 1) + ' price', disabled: dis });
      var tax = el('input', { type: 'checkbox', checked: l.taxable !== false, disabled: dis });
      var tot = el('span', { class: 'tot', text: money(M.lineTotal(l)) });
      var sync = function () {
        l.desc = desc.value;
        var q = M.parseQty(qty.value); if (q !== null) l.qty = q;
        l.unit = unit.value;
        var p = M.parseAmount(price.value, cur()); if (p !== null && p >= 0) l.price = p;
        l.taxable = tax.checked;
        tot.textContent = money(M.lineTotal(l));
        drawSums();
      };
      [desc, qty, unit, price].forEach(function (x) { x.addEventListener('input', sync); });
      tax.addEventListener('change', sync);
      var step = function (by) { return function () { var q = Math.max(0, Math.round(((M.parseQty(qty.value) || 0) + by) * 1000) / 1000); qty.value = String(q); sync(); }; };
      return el('div', { class: 'line' }, [
        el('label', {}, ['What', desc]),
        el('div', { class: 'row3' }, [
          el('label', {}, ['Qty', el('div', { class: 'qty' }, [el('button', { type: 'button', text: '-', 'aria-label': 'One less', onclick: step(-1), disabled: dis }), qty, el('button', { type: 'button', text: '+', 'aria-label': 'One more', onclick: step(1), disabled: dis })])]),
          el('label', {}, ['Unit', unit]),
          el('label', {}, ['Price', price])
        ]),
        el('div', { class: 'foot' }, [
          el('label', { class: 'check' }, [tax, 'Taxed']),
          tot,
          dis ? null : el('button', { type: 'button', class: 'btn small danger', text: 'Remove', 'aria-label': 'Remove line ' + (i + 1), onclick: function () { readForm(); editing.lines.splice(i, 1); drawLines(); } })
        ])
      ]);
    }));
    if (!d.lines.length) $('lines').appendChild(el('p', { class: 'hint', text: S.items.length ? 'Tap a saved item above, or add a line.' : 'Add a line for each thing you charge for.' }));
    drawSums();
  }

  function drawSums() {
    var d = editing;
    var disc = M.parseAmount($('d-discount').value, cur());
    d.discount = disc === null || disc < 0 ? 0 : disc;
    var r = Number(String($('d-tax').value).replace(',', '.'));
    d.taxRate = isFinite(r) && r >= 0 && r <= 100 ? r : 0;
    var t = M.totals(d);
    var rows = [el('tr', {}, [el('th', { text: 'Subtotal' }), el('td', { text: money(t.subtotal) })])];
    if (t.discount) rows.push(el('tr', {}, [el('th', { text: 'Discount' }), el('td', { text: '-' + money(t.discount) })]));
    if (d.taxRate) rows.push(el('tr', {}, [el('th', { text: (d.taxLabel || 'Tax') + ' ' + d.taxRate + '%' }), el('td', { text: money(t.tax) })]));
    rows.push(el('tr', { class: 'grand' }, [el('th', { text: 'Total' }), el('td', { text: money(t.total) })]));
    if (t.paid) rows.push(el('tr', {}, [el('th', { text: 'Paid' }), el('td', { text: '-' + money(t.paid) })]), el('tr', { class: 'grand' }, [el('th', { text: 'Still owed' }), el('td', { text: money(t.due) })]));
    $('sums').replaceChildren.apply($('sums'), rows);
  }
  $('d-discount').addEventListener('input', drawSums);
  $('d-tax').addEventListener('input', drawSums);
  $('add-line').addEventListener('click', function () { readForm(); editing.lines.push({ desc: '', qty: 1, unit: '', price: 0, taxable: true }); drawLines(); var all = $('lines').querySelectorAll('.line'); all[all.length - 1].querySelector('input').focus(); });
  $('c-name').addEventListener('change', function () {
    var c = S.clients.find(function (x) { return x.name.toLowerCase() === $('c-name').value.trim().toLowerCase(); });
    if (c) { $('c-phone').value = c.phone; $('c-email').value = c.email; $('c-address').value = c.address; }
  });

  function readForm() {
    var d = editing;
    d.client = { name: $('c-name').value, phone: $('c-phone').value, email: $('c-email').value, address: $('c-address').value };
    d.title = $('d-title').value; d.siteAddress = $('d-site').value; d.issueDate = $('d-issue').value; d.dueDate = $('d-due').value; d.notes = $('d-notes').value;
    drawSums();
    return d;
  }
  function saveDoc() {
    var d = readForm();
    var badPrice = $('lines').querySelector('input[aria-label$="price"]');
    var bad = Array.prototype.some.call($('lines').querySelectorAll('input[inputmode=decimal]'), function (x) { return x.getAttribute('aria-label').indexOf('price') >= 0 ? M.parseAmount(x.value, cur()) === null && x.value.trim() !== '' : M.parseQty(x.value) === null; });
    if (bad && badPrice) return Promise.reject(new Error('Check the quantities and prices: one isn\'t a number.'));
    return api('PUT', 'docs/' + d.id, { client: d.client, title: d.title, siteAddress: d.siteAddress, issueDate: d.issueDate, dueDate: d.dueDate, lines: d.lines, discount: d.discount, taxRate: d.taxRate, notes: d.notes }).then(function () {
      var fresh = S.docs.find(function (x) { return x.id === d.id; });
      editing = JSON.parse(JSON.stringify(fresh));
      // Remember a new client for next time.
      var name = d.client.name.trim();
      if (name && !S.clients.some(function (c) { return c.name.toLowerCase() === name.toLowerCase(); })) return api('POST', 'clients', d.client).catch(function () {});
    });
  }
  $('doc-form').addEventListener('submit', function (e) {
    e.preventDefault();
    $('doc-error').textContent = '';
    saveDoc().then(function () { toast('Saved.'); fillDoc(); }).catch(function (err) { $('doc-error').textContent = err.message; });
  });
  $('back').addEventListener('click', function () { go(editing && editing.kind === 'quote' ? 'quotes' : 'invoices'); });

  function act(label, fn, cls) { return el('button', { type: 'button', class: 'btn small' + (cls ? ' ' + cls : ''), text: label, onclick: fn }); }
  function after(p, msg) { return p.then(function (r) { if (msg) toast(msg); var d = S.docs.find(function (x) { return x.id === editing.id; }); if (d) { editing = JSON.parse(JSON.stringify(d)); fillDoc(); } return r; }).catch(function (e) { $('doc-error').textContent = e.message; }); }
  function drawActions() {
    var d = editing;
    var st = d.status;
    var a = [];
    var saveFirst = function (fn) { return function () { $('doc-error').textContent = ''; (locked(d) ? Promise.resolve() : saveDoc()).then(fn).catch(function (e) { $('doc-error').textContent = e.message; }); }; };
    if (st === 'draft' || st === 'sent' || (d.kind === 'quote' && st === 'declined')) a.push(act(st === 'draft' ? 'Send' : 'Send again', saveFirst(function () { return sendSheet(false); }), 'primary'));
    if (d.kind === 'invoice' && st === 'sent') {
      a.push(act('Mark paid', function () { paySheet(); }));
      if (M.overdueDays(d, S.today)) a.push(act('Send a reminder', function () { sendSheet(true); }));
    }
    if (d.kind === 'quote' && st === 'sent') { a.push(act('Accepted', function () { after(api('POST', 'docs/' + d.id + '/accept'), 'Marked as accepted.'); })); a.push(act('Declined', function () { after(api('POST', 'docs/' + d.id + '/decline'), 'Marked as declined.'); })); }
    if (d.kind === 'quote' && (st === 'accepted' || st === 'sent')) a.push(act('Turn into invoice', saveFirst(function () { return api('POST', 'docs/' + d.id + '/invoice').then(function (r) { toast('Invoice made from the quote.'); go('doc/' + r.id); }); }), st === 'accepted' ? 'primary' : ''));
    if (d.invoiceId) a.push(act('Open the invoice', function () { go('doc/' + d.invoiceId); }));
    if (st !== 'draft' && !DEMO) a.push(el('a', { class: 'btn small', href: S.publicUrl + '/d/' + d.token, target: '_blank', rel: 'noopener', text: 'What they see' }));
    a.push(act('Copy', function () { api('POST', 'docs/' + d.id + '/copy').then(function (r) { toast('Copied to a new draft.'); go('doc/' + r.id); }).catch(function (e) { $('doc-error').textContent = e.message; }); }));
    if (d.kind === 'invoice' && st === 'sent' && !d.payments.length) a.push(act('Void', function () { if (confirm('Void invoice ' + d.number + '? It stays in your records as void.')) after(api('POST', 'docs/' + d.id + '/void'), 'Invoice voided.'); }, 'danger'));
    if (st === 'draft') a.push(act('Delete draft', function () { if (confirm('Delete this draft?')) api('DELETE', 'docs/' + d.id).then(function () { toast('Draft deleted.'); go(d.kind === 'quote' ? 'quotes' : 'invoices'); }).catch(function (e) { $('doc-error').textContent = e.message; }); }, 'danger'));
    $('doc-actions').replaceChildren.apply($('doc-actions'), a);
  }

  function drawPayments() {
    var d = editing;
    $('payments-box').hidden = d.kind !== 'invoice' || !d.payments.length;
    $('payments').replaceChildren.apply($('payments'), d.payments.map(function (p) {
      return el('li', {}, [el('span', { text: niceDate(p.date) + ' · ' + { card: 'Card', bank: 'Bank transfer', cash: 'Cash', check: 'Check', other: 'Other' }[p.method] }), el('b', { class: 'amt', text: money(p.amount) }),
        d.status === 'void' ? null : act('Remove', function () { if (confirm('Remove this payment?')) after(api('DELETE', 'docs/' + d.id + '/payments/' + p.id), 'Payment removed.'); }, 'danger')]);
    }));
  }

  /* ------------------------------------------------------------- sheets */
  function sheet(title, kids) {
    $('sheet-title').textContent = title;
    $('sheet-body').replaceChildren.apply($('sheet-body'), kids);
    if (!$('sheet').open) $('sheet').showModal();
  }
  function closeSheet() { if ($('sheet').open) $('sheet').close(); }

  function messageFor(d, link, reminder) {
    var t = M.totals(d);
    var biz = S.settings.business.name;
    var hi = 'Hi ' + firstName(d.client.name) + ', ';
    var what = d.title ? ' for ' + d.title : '';
    var body = reminder
      ? hi + 'a friendly reminder that invoice ' + d.number + what + ' (' + money(t.due) + ') was due on ' + niceDate(d.dueDate) + '. You can pay it here: ' + link
      : d.kind === 'quote'
        ? hi + 'here\'s your quote ' + d.number + what + ': ' + money(t.total) + '. You can see it and accept it here: ' + link
        : hi + 'here\'s invoice ' + d.number + what + ': ' + money(t.due) + ', due ' + niceDate(d.dueDate) + '. You can see it and pay it here: ' + link;
    return body + (biz ? '\nThanks, ' + biz : '\nThanks');
  }

  function sendSheet(reminder) {
    var d = editing;
    $('doc-error').textContent = '';
    return api('POST', 'docs/' + d.id + '/send').then(function (r) {
      var fresh = S.docs.find(function (x) { return x.id === d.id; });
      editing = JSON.parse(JSON.stringify(fresh));
      fillDoc();
      var link = r.link;
      var text = messageFor(editing, link, reminder);
      var subject = reminder ? 'Reminder: invoice ' + editing.number : docName(editing) + (S.settings.business.name ? ' from ' + S.settings.business.name : '');
      var kids = [el('p', { class: 'hint', text: reminder ? 'Your reminder is ready. Send it from your phone:' : docName(editing) + ' is ready. Send the link from your phone:' }), el('div', { class: 'msgtext', text: text })];
      var phone = editing.client.phone.replace(/[^\d+]/g, '');
      if (phone) kids.push(el('a', { class: 'btn primary', href: 'sms:' + phone + '?&body=' + encodeURIComponent(text), text: 'Text it to ' + editing.client.phone }));
      if (editing.client.email) kids.push(el('a', { class: 'btn' + (phone ? '' : ' primary'), href: 'mailto:' + encodeURIComponent(editing.client.email) + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(text), text: 'Email it to ' + editing.client.email }));
      if (navigator.share) kids.push(act('Share another way', function () { navigator.share({ title: subject, text: text }).catch(function () {}); }));
      kids.push(act('Copy the message', function () { copy(text, 'Message copied.'); }));
      kids.push(el('p', { class: 'hint', text: DEMO ? 'In the demo, the link is made up and nothing is sent.' : 'The link opens ' + (editing.kind === 'quote' ? 'the quote, where they can accept it.' : 'the invoice, where they can pay it.') }));
      sheet(reminder ? 'Send a reminder' : 'Send ' + docName(editing), kids);
    }).catch(function (e) { $('doc-error').textContent = e.message; });
  }
  function copy(text, done) {
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast(done); }, function () { toast('Couldn\'t copy. Press and hold the message to copy it.'); });
    else toast('Press and hold the message to copy it.');
  }

  function paySheet() {
    var d = editing;
    var due = M.totals(d).due;
    var amount = el('input', { type: 'text', inputmode: 'decimal', value: plain(due), 'aria-label': 'Amount paid' });
    var method = el('select', { 'aria-label': 'How it was paid' }, [['bank', 'Bank transfer'], ['cash', 'Cash'], ['card', 'Card'], ['check', 'Check'], ['other', 'Other']].map(function (o) { return el('option', { value: o[0], text: o[1] }); }));
    var err = el('p', { class: 'error', role: 'alert' });
    sheet('Mark ' + docName(d) + ' paid', [
      el('label', {}, ['Amount', amount]), el('label', {}, ['How', method]),
      el('button', { type: 'button', class: 'btn primary', text: 'Save payment', onclick: function () {
        var a = M.parseAmount(amount.value, cur());
        if (a === null) { err.textContent = 'Type the amount, such as 120.50.'; return; }
        api('POST', 'docs/' + d.id + '/payments', { amount: a, method: method.value }).then(function () { closeSheet(); after(Promise.resolve(), a >= due ? 'Paid in full.' : 'Payment saved.'); }).catch(function (e) { err.textContent = e.message; });
      } }), err
    ]);
  }

  /* ------------------------------------------------------ clients, items */
  function renderClients() {
    $('clients').replaceChildren.apply($('clients'), S.clients.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (c) {
      var count = S.docs.filter(function (d) { return d.client.name.toLowerCase() === c.name.toLowerCase(); }).length;
      return el('li', {}, [el('b', { text: c.name }), act('Edit', function () { clientSheet(c); }), el('span', { class: 'sub', text: [c.phone, c.email, count ? count + (count === 1 ? ' quote or invoice' : ' quotes and invoices') : ''].filter(Boolean).join(' · ') })]);
    }));
    if (!S.clients.length) $('clients').appendChild(el('li', { class: 'empty', text: 'Clients you send to are saved here.' }));
  }
  function clientSheet(c) {
    var f = { name: el('input', { type: 'text', value: c ? c.name : '', maxlength: '120' }), phone: el('input', { type: 'tel', value: c ? c.phone : '', maxlength: '40' }), email: el('input', { type: 'email', value: c ? c.email : '', maxlength: '200' }), address: el('textarea', { rows: '2', maxlength: '300' }) };
    f.address.value = c ? c.address : '';
    var err = el('p', { class: 'error', role: 'alert' });
    var body = function () { return { name: f.name.value, phone: f.phone.value, email: f.email.value, address: f.address.value }; };
    sheet(c ? 'Edit ' + c.name : 'Add a client', [el('label', {}, ['Name', f.name]), el('label', {}, ['Mobile', f.phone]), el('label', {}, ['Email', f.email]), el('label', {}, ['Address', f.address]),
      el('button', { type: 'button', class: 'btn primary', text: 'Save', onclick: function () { api(c ? 'PUT' : 'POST', c ? 'clients/' + c.id : 'clients', body()).then(function () { closeSheet(); render(); toast('Client saved.'); }).catch(function (e) { err.textContent = e.message; }); } }),
      c ? act('Delete client', function () { if (confirm('Delete ' + c.name + '? Their quotes and invoices stay.')) api('DELETE', 'clients/' + c.id).then(function () { closeSheet(); render(); }); }, 'danger') : null, err]);
  }
  $('new-client').addEventListener('click', function () { clientSheet(null); });

  function renderItems() {
    $('items').replaceChildren.apply($('items'), S.items.map(function (it) {
      return el('li', {}, [el('b', { text: it.name }), act('Edit', function () { itemSheet(it); }), el('span', { class: 'sub', text: money(it.price) + (it.unit ? ' per ' + it.unit : '') + (it.taxable ? '' : ' · no tax') })]);
    }));
    if (!S.items.length) $('items').appendChild(el('li', { class: 'empty', text: 'Add your labour rate, call-out fee and the parts you use most.' }));
  }
  function itemSheet(it) {
    var name = el('input', { type: 'text', value: it ? it.name : '', maxlength: '200', placeholder: 'Such as Labour' });
    var unit = el('input', { type: 'text', value: it ? it.unit : '', maxlength: '12', placeholder: 'h, m, each, or blank' });
    var price = el('input', { type: 'text', inputmode: 'decimal', value: it ? plain(it.price) : '' });
    var taxable = el('input', { type: 'checkbox', checked: it ? it.taxable : true });
    var err = el('p', { class: 'error', role: 'alert' });
    sheet(it ? 'Edit ' + it.name : 'Add an item', [el('label', {}, ['Name', name]), el('div', { class: 'two' }, [el('label', {}, ['Price', price]), el('label', {}, ['Per', unit])]), el('label', { class: 'check' }, [taxable, 'Charge tax on it']),
      el('button', { type: 'button', class: 'btn primary', text: 'Save', onclick: function () {
        var p = M.parseAmount(price.value, cur());
        if (p === null || p < 0) { err.textContent = 'Type the price, such as 65 or 12.50.'; return; }
        api(it ? 'PUT' : 'POST', it ? 'items/' + it.id : 'items', { name: name.value, unit: unit.value, price: p, taxable: taxable.checked }).then(function () { closeSheet(); render(); toast('Item saved.'); }).catch(function (e) { err.textContent = e.message; });
      } }),
      it ? act('Delete item', function () { if (confirm('Delete ' + it.name + '?')) api('DELETE', 'items/' + it.id).then(function () { closeSheet(); render(); }); }, 'danger') : null, err]);
  }
  $('new-item').addEventListener('click', function () { itemSheet(null); });

  /* ----------------------------------------------------------- settings */
  var LOCALES = [['en-US', '1,234.50 (US)'], ['en-GB', '1,234.50 (UK)'], ['en-AU', '1,234.50 (Australia)'], ['en-CA', '1,234.50 (Canada)'], ['en-NZ', '1,234.50 (New Zealand)'], ['en-IE', '1,234.50 (Ireland)'], ['en-IN', '1,23,456.50 (India)'], ['de-DE', '1.234,50 (Germany)'], ['fr-FR', '1 234,50 (France)'], ['es-ES', '1.234,50 (Spain)'], ['nl-NL', '1.234,50 (Netherlands)']];
  function renderSettings() {
    var s = S.settings;
    if (!$('s-locale').children.length) $('s-locale').replaceChildren.apply($('s-locale'), LOCALES.map(function (l) { return el('option', { value: l[0], text: l[1] }); }));
    if (document.activeElement && $('settings-form').contains(document.activeElement)) return;
    $('s-name').value = s.business.name; $('s-address').value = s.business.address; $('s-phone').value = s.business.phone; $('s-email').value = s.business.email; $('s-taxno').value = s.business.taxNumber;
    $('s-currency').value = s.currency; $('s-locale').value = s.locale; $('s-taxlabel').value = s.taxLabel; $('s-tax').value = String(s.taxRate);
    $('s-terms').value = s.termsDays; $('s-quotedays').value = s.quoteDays; $('s-nextinv').value = s.nextInvoice; $('s-nextq').value = s.nextQuote;
    $('s-pay').value = s.paymentInstructions; $('s-footer').value = s.footer; $('s-stripe').value = '';
    $('s-stripe-state').replaceChildren(document.createTextNode(s.stripeFromServer ? 'Card payments are on, with the key set on the server.' : s.hasStripe ? 'Card payments are on' + (s.stripeTest ? ', in Stripe\'s test mode. ' : '. ') : 'Card payments are off. Without a key, invoices show your bank details only.'));
    if (s.hasStripe && !s.stripeFromServer) $('s-stripe-state').appendChild(act('Turn off card payments', function () { api('PUT', 'settings', { stripeKey: '' }).then(function () { renderSettings(); toast('Card payments are off.'); }); }));
  }
  $('settings-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var body = {
      business: { name: $('s-name').value, address: $('s-address').value, phone: $('s-phone').value, email: $('s-email').value, taxNumber: $('s-taxno').value },
      currency: $('s-currency').value.trim().toUpperCase(), locale: $('s-locale').value, taxLabel: $('s-taxlabel').value, taxRate: Number(String($('s-tax').value).replace(',', '.')),
      termsDays: Number($('s-terms').value), quoteDays: Number($('s-quotedays').value), nextInvoice: Number($('s-nextinv').value), nextQuote: Number($('s-nextq').value),
      paymentInstructions: $('s-pay').value, footer: $('s-footer').value
    };
    if ($('s-stripe').value.trim()) body.stripeKey = $('s-stripe').value.trim();
    $('settings-msg').textContent = '';
    if (document.activeElement) document.activeElement.blur();
    api('PUT', 'settings', body).then(function () { $('settings-msg').textContent = 'Saved.'; render(); }).catch(function (err) { $('settings-msg').textContent = err.message; });
  });
  function exportLink() { var q = []; if ($('x-from').value) q.push('from=' + $('x-from').value); if ($('x-to').value) q.push('to=' + $('x-to').value); $('export').href = '../api/export.csv' + (q.length ? '?' + q.join('&') : ''); }
  $('x-from').addEventListener('change', exportLink);
  $('x-to').addEventListener('change', exportLink);
  $('export').addEventListener('click', function (e) { if (DEMO) { e.preventDefault(); toast('In the demo there is no file to download.'); } });
  $('sign-out').addEventListener('click', function () { if (DEMO) return toast('There is nothing to sign out of in the demo.'); api('POST', 'logout').then(function () { location.reload(); }); });

  /* -------------------------------------------------------------- start */
  function start() {
    return api('GET', 'state').then(function () {
      $('login').hidden = true;
      $('shell').hidden = false;
      setView(location.hash.slice(1));
    });
  }
  if (DEMO) $('demo-bar').hidden = false;
  start().catch(function () { /* the sign-in screen is showing */ });
})();
