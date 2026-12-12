# THEO Workbench & Remote Command PWA

Primary mobile and desktop Split-Workbench Progressive Web App for **THEO**, managing **Google Antigravity** and **Claude Code** sessions across paired hosts.

- **Live URL:** https://theo.husseinbdeir.workers.dev/
- **Stack:** Vanilla JS PWA, Cloudflare Edge Relay WebSockets & Durable Object Store (`TheoRelayRoom` / `TheoStoreRoom`), loopback host service (`127.0.0.1:4318`), Web Push (`VAPID`)
- **Verify:** `node scripts/verify_theo_pwa.cjs` and `node scripts/verify_design_tokens.cjs`
- **Deploy:** `node scripts/deploy_cf.mjs`
  - The browser gate is the experience gate (`scripts/verify_experience.cjs`). The VS Code sidebar parity gate (`verify_vscode_parity.cjs`) was retired on 2026-12-12, when the owner stopped using VS Code: the PWA is no longer compared with the sidebar.
  - When the experience gate passes, the deploy records what it was shown in `~/.theo/deploy-gate-passes/`. A later `--redeploy` on the same inputs skips the gate and says so. The inputs are the staged PWA files apart from `theo-hub-bundle.zip`, the gate scripts, the browser, the OS build and revision, fonts and text engine, the locale and time zone, and the Node runtime. A gate failure forgets any pass for its inputs. A pass is recorded only if those inputs are unchanged after the gate has run, and it counts for 7 days. Theo-hub bundle releases use `--redeploy`. Pass `--force-browser-gates` (or set `THEO_FORCE_BROWSER_GATES=1`) to run the gate anyway. The token, provider-parity and shell checks always run. Tests: `node scripts/verify_gate_pass_cache.cjs` and `node scripts/verify_deploy_gate_sharing.cjs`.
