<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/tailgate-logo-on-dark.svg">
    <img src="assets/brand/tailgate-logo.svg" alt="Tailgate" width="280">
  </picture>
</p>

<p align="center"><b>Send the quote or invoice before you leave the job.</b><br>Quotes and invoices for builders and trades, made on your phone in a couple of minutes. Save your rates once, tap them in, text the customer a link, and get paid by card through your own Stripe account or by bank transfer. You host it.</p>

<p align="center">
  <a href="https://amancollective.github.io/tailgate/app/"><b>Try the demo</b></a> ·
  <a href="#install-it">Install it</a> ·
  <a href="#taking-card-payments">Taking card payments</a>
</p>

![Two phones. On the left, Tailgate with invoice 1042 for a made-up kitchen job: three lines, a total of $537.84, and a sheet to text it to the customer. On the right, what the customer sees: the invoice with a button to pay $537.84 by card, and bank details.](docs/example.png)

## What it does

Paperwork waits until you have the energy, and payment waits with it. Tailgate is quick enough to use on site, so the paperwork is done when the job is.

- **Made for a phone.** Big buttons, your saved rates and parts to tap in, and a stepper for hours and quantities. Totals and tax update as you go.
- **Quotes that become invoices.** Send a quote; the customer accepts it from the link. One tap turns it into the invoice, with the same lines.
- **Send by text or email.** Tailgate writes the message with the link, and your phone sends it: a text to their mobile, or an email. Nothing goes through anyone else's servers.
- **The customer's page.** The link opens a clean page with the quote or invoice, a button to accept the quote or pay by card, and your bank details. It prints to PDF.
- **Card payments.** Through your own Stripe account, straight to you. Tailgate never sees card details.
- **What's owed.** What's still to be paid and what's overdue, at the top of the list, with a reminder ready to send. Record bank, cash and check payments, in full or in part.
- **For your accountant.** Download a month's invoices as a spreadsheet file.

[Try the demo](https://amancollective.github.io/tailgate/app/) on your phone. It has a made-up plumbing business, and nothing is sent.

**What it doesn't do.** Tailgate doesn't send texts or emails itself or chase customers automatically: you send from your phone, and it tells you who's overdue. It isn't accounting software and doesn't file taxes. It's for one business; there's one password.

## Install it

Your customers open the links you send, so Tailgate needs to run somewhere they can reach, with HTTPS.

**On Render:** fork this repository, then in [Render](https://render.com) choose **New**, then **Blueprint**, and pick your fork. When it asks, set `TZ` to your time zone, such as `America/Chicago`, so dates are right (you can leave `TAILGATE_STRIPE_KEY` empty). Once it's running, set `TAILGATE_PUBLIC_URL` to the address Render gave you, such as `https://tailgate-abcd.onrender.com`. Your data is kept on a disk, which needs one of Render's paid plans. Sign in with the `TAILGATE_PASSWORD` that Render made for you, under **Environment**.

**With Docker:**

```bash
docker build -t tailgate .
docker run -d -p 8080:8080 -v tailgate-data:/data \
  -e TAILGATE_PASSWORD='choose-a-long-password' \
  -e TAILGATE_PUBLIC_URL='https://invoices.your-business.com' \
  -e TZ='America/Chicago' \
  tailgate
```

**To try it on your own computer:** you need [Node.js](https://nodejs.org) 22 or newer.

```bash
git clone https://github.com/amancollective/tailgate.git
cd tailgate
npm start
```

Open [http://localhost:8080](http://localhost:8080). Without a password it only answers on that computer, so customers can't open your links yet.

**Add it to your home screen.** Open Tailgate on your phone, sign in, and use **Add to Home Screen** (Safari's Share button, or Chrome's menu). It opens like an app.

## First steps

1. In **Settings**, add your business name, address and phone, your currency, your tax name and rate (such as Sales tax 8%), and when invoices are due. If you have a licence or tax number, add it.
2. Under **Getting paid**, add your bank details for transfers, and a Stripe key if you want card payments.
3. In **Items**, save your labour rate, call-out fee and the parts you use most.
4. Tap **New invoice** or **New quote**, tap your items in, and tap **Send**.

## Taking card payments

Tailgate uses [Stripe Checkout](https://docs.stripe.com/payments/checkout): your customer taps **Pay by card**, pays on Stripe's page, and comes back to the invoice, which is then marked paid. The money goes to your Stripe account and then your bank, and Stripe charges its own fees (see Stripe's pricing page).

1. Make a [Stripe](https://stripe.com) account, or sign in to yours.
2. In Stripe's Dashboard, open **Developers**, then **API keys**. Copy the **Secret key** (it starts with `sk_live_`). Or make a restricted key with **Checkout Sessions: Write**, which is all Tailgate needs.
3. Paste it in Tailgate's **Settings** under **Stripe secret key**, or set `TAILGATE_STRIPE_KEY` on the server.

To try it first, use a test key (`sk_test_...`) and [Stripe's test cards](https://docs.stripe.com/testing). Tailgate says when it's in test mode.

Tailgate records a card payment when the customer comes back to the invoice after paying, and it checks with Stripe first. If they close their browser before coming back, you'll see the payment in Stripe: open the invoice and tap **Mark paid**.

## How totals are worked out

All amounts are kept in whole cents. Each line is quantity × price, rounded to the cent. A discount is taken off before tax, shared between taxed and untaxed lines. Tax is worked out once on the taxed total and rounded to the cent (half a cent rounds up). Untick **Taxed** on a line that has no tax, such as disposal fees, if that's right where you work. Tailgate does the arithmetic, not tax advice.

## Settings

| Setting | What it does |
| --- | --- |
| `TAILGATE_PASSWORD` | Your password. Needed on any server. Without it, Tailgate only answers on the computer it runs on. |
| `TAILGATE_PUBLIC_URL` | The address customers use, such as `https://invoices.your-business.com`, for the links you send and card payments. |
| `TAILGATE_STRIPE_KEY` | Optional. Your Stripe key, instead of entering it in the app. |
| `TZ` | Your time zone, such as `Europe/London`, so invoice dates and due dates are right. |
| `TAILGATE_SECRET` | Optional. Signs your sign-in cookie. Set a long random value so sign-ins survive restarts. |
| `TAILGATE_DATA_DIR` | Where everything is kept. Default `./data`. |
| `TAILGATE_TRUST_PROXY` | Set to `1` behind a proxy such as Render's. |
| `PORT`, `HOST` | Where to listen. Default `127.0.0.1:8080`; use `HOST=0.0.0.0` on a server. |

Everything is kept in the data folder: `tailgate.json` (quotes, invoices, clients and items) and `config.json` (your details and Stripe key, readable only by the account running Tailgate). Back up that folder. Each quote and invoice has its own long, random link; anyone with the link can see it, so send it only to your customer.

## Making changes

```bash
npm test        # totals and rounding, quotes, invoices, payments, the customer's page and card payments (with a pretend Stripe)
npm run build   # copy the money maths into the app after you change src/money.js
```

See [CONTRIBUTING.md](CONTRIBUTING.md).

## Want help?

Tailgate is made by **Aman Dudeja**. If you'd like it set up for your business, or a fractional CFO to look at the numbers behind it, get in touch at **[amandudeja.com](https://amandudeja.com)**.

## Licence

Tailgate is released under the [GNU Affero General Public Licence v3.0](LICENSE). You can use it and change it for free. If you change it and offer it to other people as a hosted service, you must share your changes under the same licence. We chose the AGPL so an invoicing tool that tradespeople rely on stays open, even when someone runs it for them as a paid service.

The fonts are under the SIL Open Font Licence (see [site/fonts](site/fonts/README.md)). The business, customers and jobs in the demo are made up. Stripe is a trademark of its owner, and Tailgate isn't connected with it. The Tailgate name and logo identify this project; see [docs/brand.md](docs/brand.md) for how to use them.

## Contributing

Bug reports, ideas and fixes are welcome, especially from people who invoice from the van. Start with [CONTRIBUTING.md](CONTRIBUTING.md).
