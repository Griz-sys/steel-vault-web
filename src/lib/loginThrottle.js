// In-memory login throttle, keyed by email. Sufficient for this app's
// single-instance deployment (one `web` container in docker-compose.prod.yml).
// Not shared across restarts/replicas by design.

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS = 5;

const attempts = new Map(); // email -> { count, firstAttemptAt }

function prune(key) {
  const entry = attempts.get(key);
  if (entry && Date.now() - entry.firstAttemptAt > WINDOW_MS) {
    attempts.delete(key);
  }
}

// Throws if the given email has exceeded the failed-attempt threshold.
export function assertNotThrottled(email) {
  const key = String(email || '').toLowerCase();
  prune(key);
  const entry = attempts.get(key);
  if (entry && entry.count >= MAX_ATTEMPTS) {
    const retryMinutes = Math.ceil((WINDOW_MS - (Date.now() - entry.firstAttemptAt)) / 60000);
    throw new Error(`Too many failed login attempts. Try again in ${Math.max(retryMinutes, 1)} minute(s).`);
  }
}

export function recordFailure(email) {
  const key = String(email || '').toLowerCase();
  prune(key);
  const entry = attempts.get(key);
  if (entry) {
    entry.count += 1;
  } else {
    attempts.set(key, { count: 1, firstAttemptAt: Date.now() });
  }
}

export function recordSuccess(email) {
  attempts.delete(String(email || '').toLowerCase());
}
