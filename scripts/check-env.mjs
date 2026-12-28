// Fails if a browser-visible variable looks like a secret. Everything VITE_* ends up in the public bundle.
import { readFileSync, existsSync } from 'node:fs';

const files = ['.env', '.env.local', '.env.production', '.env.example'].filter(existsSync);
const problems = [];
const decodeRole = (value) => {
  const parts = value.split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role ?? null;
  } catch {
    return null;
  }
};
const sources = [
  ...files.map((f) => [f, readFileSync(f, 'utf8')]),
  ['process environment', Object.entries(process.env).filter(([k]) => k.startsWith('VITE_')).map(([k, v]) => `${k}=${v}`).join('\n')],
];
for (const [name, text] of sources) {
  for (const line of text.split('\n')) {
    const m = /^\s*(VITE_[A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    const [, key, raw] = m;
    const value = raw.trim().replace(/^["']|["']$/g, '');
    if (/SERVICE_ROLE|JWT_SECRET|ADMIN|SECRET|PEPPER|PASSWORD/i.test(key)) problems.push(`${name}: ${key} must not be a browser variable`);
    if (decodeRole(value) === 'service_role') problems.push(`${name}: ${key} holds a service-role key`);
    if (/^tl_[A-Za-z0-9]{8}_/.test(value)) problems.push(`${name}: ${key} holds a TraceLens API key`);
    if (/^sb_secret_/.test(value)) problems.push(`${name}: ${key} holds a Supabase secret key`);
  }
}
if (problems.length) {
  console.error('Unsafe browser configuration:\n - ' + problems.join('\n - '));
  process.exit(1);
}
console.log('Browser configuration looks safe.');
