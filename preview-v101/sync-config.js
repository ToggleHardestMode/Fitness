// The owner's private sync server. The address and the publishable key are public by design: neither can read a record.
// Never put a secret key or password here. A device sends nothing until the owner signs in on it.
// Set this to null to take sync out of the app: no section, no storage, no request. Records stay on each device.
// Decision: docs/decisions/2026-12-26-optional-two-way-sync.md. The browser policy in index.html must allow the same address.
export const SYNC_SERVER = { url: 'https://qadfiookgtwnesmygfjl.supabase.co', key: 'sb_publishable_ieBqP65QgkjTHIHT7vFrlA_ygJWQqTj' };
