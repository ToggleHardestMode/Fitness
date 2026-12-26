# Private sync server: local test

Step S3 of the [optional sync decision](../../docs/decisions/2026-12-26-optional-two-way-sync.md). The tables, access rules and save function are in `supabase/migrations/`. The app does not use them yet, no online project exists, and `npm test` does not need any of this.

## Run it

Needs Podman or Docker, Node 22 and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started) (tested with 3.8.0). Use made-up data only.

**Keep it off the network first.** The CLI opens its ports on every network interface, with a published test password. With Podman, put this in a file and point `CONTAINERS_CONF_OVERRIDE` at it:

```toml
[network]
default_host_ips = ["127.0.0.1"]
```

Then, from the repository root:

```sh
export SUPABASE_TELEMETRY_DISABLED=1
supabase start -x studio,realtime,storage-api,imgproxy,edge-runtime,logflare,vector,mailpit,postgres-meta,supavisor
ss -ltn | grep 5439        # every line must show 127.0.0.1
supabase db reset --local  # erases the local test database
set -a; eval "$(supabase status -o env | grep -E '^(API_URL|PUBLISHABLE_KEY|SECRET_KEY)=')"; set +a
node --test qa/sync-server/server.test.mjs   # with Docker: CONTAINER_TOOL=docker
supabase stop --no-backup
```

Reset the database before each run.

## For step S4

- `JSON.stringify(key)` is a record's name in `sync-merge.js`, and `key[0]` is its kind.
- Read `sync_state` first and stop if `copy_id` or `format` is not the known one, or `change` went backwards.
- Read records with `change` above the last one seen, ordered by `change`, until a page is empty. If a record appears twice, use the later one.
- Check text before sending. Half an emoji or a NUL character makes Supabase refuse the whole request. Nothing is saved, but nothing else gets through either.
- An online project needs the same checks run again. Its sign-up setting is not copied from `config.toml`. Turn off **new sign-ups**, not the email provider, or the owner cannot sign in.
