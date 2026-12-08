# VoxNexus

**VoxNexus** is a multi-user control portal and [Axonwall](https://axonwall.com) custom plugin uniting [WatchTalk](../watchtalk/README.md), [Headscale](https://github.com/juanfont/headscale), Axonwall OpenLDAP, and [Eluvix](../eluvix/README.md) Switchyard with zero Cloudflare Tunnel or Tailscale SaaS dependencies.

- **Axonwall Custom Plugin:** `plugins/voxnexus/` (validated via `catalog.json` + `catalog.schema.json`)
- **Multi-User Isolation:** One `watchtalk-server` process isolates each LDAP user's `chat.sqlite3`, voicemails, settings, and scoped `elx_` Eluvix key (`ldap:<username>`).
- **1-Step Watch Pairing:** Portal mints a 6-character one-time code (`XXX-XXX`) & QR payload that provisions both Headscale Mesh (`wss://watch.mesh...`) and split-horizon Axonwall WAN Edge (`wss://watch...`) onto Wear OS in one tap.

## Development & Validation

```sh
pnpm install
pnpm typecheck
pnpm test
pnpm test:plugin
pnpm build
```
