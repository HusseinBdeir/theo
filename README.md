# THEO Workbench & Remote Command PWA

Primary mobile and desktop Split-Workbench Progressive Web App for **THEO**, managing **Google Antigravity** and **Claude Code** sessions across paired hosts.

- **Live URL:** https://theo.husseinbdeir.workers.dev/
- **Stack:** Vanilla JS PWA, Cloudflare Edge Relay WebSockets & Durable Object Store (`TheoRelayRoom` / `TheoStoreRoom`), loopback host service (`127.0.0.1:4318`), Web Push (`VAPID`)
- **Verify:** `node scripts/verify_theo_pwa.cjs`, `node scripts/verify_design_tokens.cjs`, and `node scripts/verify_vscode_parity.cjs`
- **Deploy:** `node scripts/deploy_cf.mjs`
  - When both browser gates (VS Code parity and experience) pass, the deploy records what they were shown in `~/.theo/deploy-gate-passes/`. A later `--redeploy` on the same inputs skips both gates and says so. The inputs are the staged PWA files apart from `theo-hub-bundle.zip`, the theo-hub sidebar resources, the gate scripts, the browser, the OS build and revision, fonts and text engine, the locale and time zone, and the Node runtime. A gate failure forgets any pass for its inputs. A pass is recorded only if those inputs are unchanged after the gates have run, and it counts for 7 days. Theo-hub bundle releases use `--redeploy`. Pass `--force-browser-gates` (or set `THEO_FORCE_BROWSER_GATES=1`) to run the gates anyway. The token, provider-parity and shell checks always run. Tests: `node scripts/verify_gate_pass_cache.cjs` and `node scripts/verify_deploy_gate_sharing.cjs`.
