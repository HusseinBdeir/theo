# How THEO renders a session turn

A completed reply has one answer. When there is work to review, its collapsed activity summary sits above the answer. The reader can open the public updates and tool steps without expanding the answer itself. A question or interrupted turn without an answer keeps its context accessible. Errors and controls stay outside the activity summary.

## Message contract

The Hub keeps the original public text. Each assistant message can also carry an ordered list named `publicSegments`.

```json
{
  "role": "assistant",
  "text": "Checking routes.\n\nAll five routes passed.",
  "publicSegments": [
    { "id": "p1", "kind": "progress", "text": "Checking routes." },
    { "id": "a1", "kind": "answer", "text": "All five routes passed." }
  ]
}
```

The collapsed view shows the answer "All five routes passed." Opening activity reveals "Checking routes." Copy and follow-up suggestions use the answer. Two answer segments stay in order even across a tool call. The same event with identical ID and content counts once. Repeated words with different IDs remain intentional.

Each segment needs a distinct nonempty string ID and a supported kind. Joining every part with two newlines must reproduce the public body exactly. A missing label, partial partition, unfamiliar kind or changed stream falls back to the full readable text. A last-tool boundary alone cannot establish which words to hide. No stored history migration is required.

Codex supplies public phase labels on supported records. Claude, Antigravity and older or flattened streams can lack labels. They retain the full text under the same shared layout until a reliable partition is available. The UI does not reconstruct private reasoning.

## Change the layout once

- `js/chat.js` combines events in `coalesceThreadMessages`. Its `projectPublicTurn` chooses the answer, public progress and source. Keep answer actions, the completed view and incremental patches in `js/transport.js` consistent.
- Keep the common structure and tokens in `js/chat.js` and `css/theo.css`. Preserve focus, open state, scroll, selection and the fast append path. Handle unknown providers as display-only without granting commands.
- For a new provider, register capabilities in both projects and supply equivalent synthetic cases for every scenario in `test/turn-fixtures/cases.json`. Include read-only providers. Keep `future-test` unregistered. Never add real account data to the examples.
- The Hub parity guard checks the registry and send capabilities. The PWA fast test checks the complete fixture matrix. The browser check compares markup, accessible actions and styles across providers. Review changes to expected content by hand. Capture desktop and phone examples before and after intentional layout changes.

## Suggested replies

All providers keep the suggested reply row collapsed. Use **+** then **Show suggested replies** to reveal it for the current answer. Starting a draft or switching sessions closes the row. Generated suggestions stay out of the placeholder and keyboard shortcuts until revealed. Shared cues from the answer, such as "Implement the plan", still work in the empty input. Selecting a reply fills a draft without sending it.

## Verify a change

Run `node --test test/turn-rendering.test.cjs`, `node scripts/verify_gate_pass_cache.cjs`, `node scripts/verify_experience.cjs` and `node scripts/verify_theo_pwa.cjs` from the PWA checkout. Check 145 exercises all providers and the fictional one, including reload, narrow screens and interactions. Check 94 protects activity order. Check 56 protects draft-only suggestion acceptance. Use isolated headless profiles and mock clipboard writes.

Deploy through `node scripts/deploy_cf.mjs` from a clean release branch. The static contract runs for every release. The required experience gate calls the browser comparison. Changes to the renderer, check, contract or cases invalidate a cached browser pass. Ship compatible Hub changes first and check both client generations. If a regression loses content or blocks actions, revert the affected changes in a fresh release and keep the stored text intact.

## Links to sessions

A regular click, tap or Enter on a THEO chat URL in a message uses the session list's navigation within the current window. Keep the link address available for copying and explicit new-tab actions. Accept the current origin or the official THEO origin, a single session UUID and an optional supported provider. Other sites and unrelated routes retain ordinary web-link behavior. Native conversation links still open through the session chip.

In replies, link the session title with `[Session title](conversation://full-session-uuid)`. THEO also turns known full UUIDs into clickable titles in chat. For older replies and new ones that abbreviate IDs, an eight-character hex prefix works when it identifies a single session in the loaded list. Numbers with no letters need a session label, @ or a session list. Explicit commit and revision labels keep their hashes. This includes inline code and lists such as `Codex sessions 01a28693 and 01a28a87`. Unknown or ambiguous prefixes stay as written. These substitutions are for display only.

Run `node --test test/session-navigation.test.cjs` to check rendering and navigation.
