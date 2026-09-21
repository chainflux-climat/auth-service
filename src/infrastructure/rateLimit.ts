import rateLimit from "express-rate-limit";

/**
 * Rate limiting for auth-service.
 *
 * There was none, anywhere, in any service. That matters most here because
 * every endpoint on this service is reachable without a credential — that is
 * what an auth service is — and two of them are expensive on someone else's
 * behalf:
 *
 *   - /auth/login fans out to user-service and rbac-service per attempt, and
 *     mints a fresh OTP session. The 3-attempt cap in LoginController bounds
 *     guesses *per session*, not per attacker: a caller who re-logs-in gets a
 *     fresh 3 every time, which turns a 6-digit OTP into roughly 333k login
 *     calls rather than an impossible search. Capping login attempts is what
 *     actually closes that, not the per-session counter.
 *   - /auth/resend-otp sends mail per call. Unlimited calls is someone else's
 *     inbox and our delivery bill.
 *
 * Counting is per-IP and in-process. Behind a load balancer that means the
 * limit is per-IP-per-instance, which is weaker than it looks — see the note
 * on trust proxy in router.ts. A shared store (Redis) is the real fix when
 * there is more than one instance; this is deliberately the cheap version that
 * removes the unbounded case today.
 */

const minutes = (n: number) => n * 60 * 1000;

// Returned instead of the default text/plain body so callers that expect JSON
// (the webapp's fetch wrapper does) get something parseable rather than a
// surprise at JSON.parse.
const jsonMessage = (message: string) => ({
  status: false,
  message,
});

/**
 * The credential-guessing surface: login, OTP verification, OTP resend.
 * Ten attempts per 15 minutes per IP. A real person mistyping a password or a
 * code stays well inside it; 333k login calls does not.
 */
export const credentialLimiter = rateLimit({
  windowMs: minutes(15),
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: jsonMessage("Too many attempts. Wait a few minutes and try again."),
  // Failed attempts are the ones worth counting; a successful login should not
  // spend the budget of the next person behind the same NAT.
  skipSuccessfulRequests: true,
});

/**
 * Outbound-mail endpoints. Tighter, and counted on success too: the cost and
 * the abuse both happen when the send succeeds, so skipping successes here
 * would skip exactly the calls worth limiting.
 */
export const otpResendLimiter = rateLimit({
  windowMs: minutes(15),
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: jsonMessage("Too many code requests. Wait a few minutes and try again."),
});

/**
 * Everything else on the service. Loose enough to be invisible in normal use —
 * this is a backstop against a scripted sweep, not a quota.
 */
export const generalLimiter = rateLimit({
  windowMs: minutes(1),
  limit: 120,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: jsonMessage("Too many requests."),
});
