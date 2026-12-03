# Payment Testing on Production

## Test Keys

Set these in Vercel Environment Variables (Production scope):

| Variable                       | Value                                                       |
| ------------------------------ | ----------------------------------------------------------- |
| `OMISE_SECRET_KEY`             | `skey_test_…`                                               |
| `NEXT_PUBLIC_OMISE_PUBLIC_KEY` | `pkey_test_…`                                               |
| `OMISE_PUBLIC_KEY`             | `pkey_test_…`                                               |
| `OMISE_WEBHOOK_SECRET`         | (set a value, must match Omise dashboard webhook config)    |
| `PAYMENT_TEST_MODE`            | `true` ONLY locally / on Preview during a test session; never in Production (the mark-paid routes refuse Production anyway) |

## Omise Dashboard Webhook Setup

1. Go to https://dashboard.omise.co → Settings → Webhooks
2. ONE webhook endpoint:
   - `https://www.9experttraining.com/api/webhooks/omise?key=<OMISE_WEBHOOK_SECRET>`

   > Note: Replace `<OMISE_WEBHOOK_SECRET>` with the actual value set in Vercel env vars.
   > Do NOT paste the placeholder text literally.

   > **DO NOT re-add a second endpoint on `genesis-lab.9expert.app`.** This step
   > used to list one, from when that preview domain was where the app lived. It
   > is redundant: production above is endpoint #1 and receives every
   > `charge.complete` directly, so the preview endpoint bought nothing and sent
   > payment traffic to an origin that is off the site's consent and analytics
   > cookies. As of round ORIGIN-1 (2026-09-09) that domain is a redirect to
   > production. If one is still registered in the Omise dashboard from an
   > earlier setup, delete it there — this file cannot remove it for you.

3. Enable events: `charge.complete`
4. Note: Omise test-mode webhooks only fire for test-mode charges — same keys must be active on both ends.

## PromptPay QR Test Flow

- Test PromptPay charges stay in `pending` status — the QR will appear but
  Omise will NOT auto-complete the charge in test mode.
- Use the `/api/registration/public/dev-mark-paid` endpoint (or
  `/api/masterclass/dev-mark-paid`) to simulate the webhook completing the
  payment. **Since 2026-12-03 both routes answer `404` unless ALL of these
  hold** (`src/lib/registration/paymentTestGate.js`):
  1. `PAYMENT_TEST_MODE=true`;
  2. the deployment is **not** Vercel Production (`VERCEL_ENV !== 'production'`)
     — so run this locally or on a Preview deployment, never on
     www.9experttraining.com;
  3. `OMISE_SECRET_KEY` is a **test** key (`skey_test_…`);
  4. the request carries an **active admin login** (the admin session cookie).

  Log in at `/admin` in the same browser first; the "mark paid" button on the
  review step (shown only with `NEXT_PUBLIC_PAYMENT_TEST_MODE=true`) then works.
  From the command line, send the admin session cookie:

```sh
  curl -X POST http://localhost:3000/api/registration/public/dev-mark-paid \
    -H "Content-Type: application/json" \
    -H "Cookie: <your admin session cookie>" \
    -d '{"id": "<registrationId from charge response>"}'
```

  Remember the database is shared with production: a test registration marked
  paid here is a real document.

## Credit Card Test

Use Omise's test card numbers: https://docs.opn.ooo/api/testing

## Security Reminder

Keep `PAYMENT_TEST_MODE` **unset** in Vercel Production. The mark-paid routes
refuse the production deployment regardless, but the flag should still never
be on there. The routes return `404` when any of the four conditions above
fails (absent flag, production deployment, live Omise key, or no admin login).
