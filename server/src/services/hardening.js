/**
 * Startup safeguards for running the platform beyond one person's machine.
 */

import { config } from '../config.js';
import { q } from '../db/index.js';
import { verifyPassword } from '../middleware/auth.js';

// The demonstration accounts' documented default password (config.js).
const DEFAULT_SEED_PASSWORD = 'Autgrc#2025';

/**
 * In production, an account still using the documented default password must
 * change it at its next sign-in. Outside production the demonstration
 * accounts keep working as documented. Returns the accounts flagged.
 */
export function enforceDefaultPasswordChange() {
  if (config.env !== 'production') return [];
  const flagged = [];
  for (const user of q.all('SELECT id, email, password_hash, must_change_password FROM users WHERE status = ?', 'active')) {
    if (user.must_change_password) continue;
    if (verifyPassword(DEFAULT_SEED_PASSWORD, user.password_hash)) {
      q.run('UPDATE users SET must_change_password = 1 WHERE id = ?', user.id);
      flagged.push(user.email);
    }
  }
  return flagged;
}

/** Warnings about the transport the platform is served over. */
export function transportWarnings({ tls }) {
  if (config.env !== 'production' || tls) return [];
  if (Number(process.env.TRUST_PROXY || 0) > 0) return [];
  return ['Production is running over plain HTTP with no reverse proxy declared (TRUST_PROXY). Serve it over HTTPS: set TLS_CERT_FILE and TLS_KEY_FILE, or put it behind a TLS-terminating proxy and set TRUST_PROXY.'];
}
