# Contributing to Tailgate

Thanks for helping. Tailgate is used on a phone, on site, often with dirty hands. Changes that keep it quick to use with one thumb, and the money exactly right, are the easiest to accept.

## Before you start

- **Bugs:** open an issue with the "Something's broken" form. Say what you did, what you expected and what you saw.
- **Ideas:** open an issue with the "Idea" form before writing code, so we can agree on the shape first.
- **Small fixes** (typos, docs, a clear bug) can go straight to a pull request.

## Working on the code

You need [Node.js](https://nodejs.org) 22 or newer. There's nothing to install from npm: Tailgate uses only what comes with Node.

```bash
npm run dev     # the app at http://localhost:8080
npm test        # run the tests (they use a pretend Stripe)
```

How it fits together:

| Path | What it does |
| --- | --- |
| `server.mjs` | The HTTP routes: the app, its API, the customer's page and card payments. |
| `src/money.js` | Line totals, tax and rounding, in whole cents. Also used by the app. |
| `src/store.js` | Quotes, invoices, clients, saved items and settings, kept in the data folder. |
| `src/page.js` | The page your customer sees for a quote or invoice. |
| `src/stripe.js` | Card payments through your own Stripe account. |
| `site/app/` | The app: invoices, quotes, clients, items and settings. Also the demo. |
| `test/` | Tests using Node's built-in test runner and a pretend Stripe. |

## Guidelines

- **The money is exact.** Amounts are whole cents. A change to totals, tax or rounding needs a test.
- **One thumb.** Every screen works on a phone, with big tap targets.
- **Your Stripe, your money.** Card payments go straight to the owner's Stripe account. Tailgate never holds money or card details.
- **No dependencies.** The server uses only Node; the pages use only the browser.
- **Plain language.** Messages and docs are read by people who aren't developers. Say what to do, not what went wrong inside.
- Add or update tests with your change, and run `npm test` before opening a pull request.

## Pull requests

Keep each one to a single change, describe what someone would see before and after, and add a screenshot for anything visual.

By contributing, you agree that your contribution is licensed under the [GNU Affero General Public Licence, version 3](LICENSE).

## Be kind

Assume good intent, keep feedback about the work, and help newcomers. Harassment of any kind isn't welcome here.
