/**
 * The gate in front of the "mark paid" payment-TEST routes:
 *   src/app/api/registration/public/dev-mark-paid/route.js
 *   src/app/api/masterclass/dev-mark-paid/route.js
 *
 * Those routes write `paid` onto a registration and send a real receipt email,
 * and the database is shared by every deployment, so the rule lives here, once.
 * ALL FOUR must hold, or the route answers 404 (not 403: a closed test route
 * should not advertise that it exists):
 *
 *   1. PAYMENT_TEST_MODE === 'true'          explicitly switched on
 *   2. VERCEL_ENV !== 'production'           never on the production deployment
 *   3. OMISE_SECRET_KEY starts 'skey_test_'  only while Omise is in test mode
 *   4. an active admin session               never anonymous
 *
 * Pure: the caller reads the session (getActiveSession) and passes it in.
 * `isPaymentTestEnv` is the env half alone, so a route can skip the session
 * read (a DB round-trip) when the env already says no.
 */

export function isPaymentTestEnv(env = {}) {
  return (
    env.PAYMENT_TEST_MODE === 'true' &&
    env.VERCEL_ENV !== 'production' &&
    String(env.OMISE_SECRET_KEY ?? '').startsWith('skey_test_')
  );
}

export function canUsePaymentTestRoute({ env = {}, session = null } = {}) {
  return isPaymentTestEnv(env) && Boolean(session?.user);
}
