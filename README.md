# THEO Workbench & Remote Command PWA

Primary mobile and desktop Split-Workbench Progressive Web App for **THEO**, managing **Google Antigravity** and **Claude Code** sessions across paired hosts.

- **Live URL:** https://theo.husseinbdeir.workers.dev/
- **Stack:** Vanilla JS PWA, Cloudflare Edge Relay WebSockets & Durable Object Store (`TheoRelayRoom` / `TheoStoreRoom`), loopback host service (`127.0.0.1:4318`), Web Push (`VAPID`)
- **Verify:** `node scripts/verify_theo_pwa.cjs`, `node scripts/verify_design_tokens.cjs`, and `node scripts/verify_vscode_parity.cjs`
- **Deploy:** `node scripts/deploy_cf.mjs`
