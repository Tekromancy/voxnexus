# VoxNexus Axonwall Plugin

Multi-user WatchTalk voice agent server, Headscale mesh ACL sync, 1-step Wear OS pairing portal, and per-user Eluvix Switchyard key/memory orchestrator for Axonwall (`v0.16.4+`).

## Managed Files

- `/etc/axonwall/voxnexus/voxnexus.env` (`0600`)
- `/etc/axonwall/voxnexus/watchtalk.env` (`0600`)
- `/etc/axonwall/caddy.d/voxnexus.caddy` (`0644`)

## Ports & Firewall

- Portal UI: `127.0.0.1:3110` (exposed on Tailscale/LAN via Caddy; WAN disabled by default)
- WatchTalk server: `127.0.0.1:8765` (exposed on `watchMeshDomain` for Tailscale/Headscale and strictly allowlisted `/pair`, `/ws`, `/voices*`, `/voicemail*`, `/push/*`, `/calls/*/missed` on `watchWanDomain`)
