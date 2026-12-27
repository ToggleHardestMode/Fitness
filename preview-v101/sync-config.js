// The private sync server: { url: 'https://<project>.supabase.co', key: '<publishable key>' }. Both are public by design.
// Never put a secret key or password here. While this is null, sync is not part of the app: no section, no storage, no request.
// Decision: docs/decisions/2026-12-26-optional-two-way-sync.md. The browser policy in index.html must allow the same address.
export const SYNC_SERVER = null;
