# Google connection: setup and care

THEO can connect one Google account for ISABI Systems. It does two things:

- **Homepage check:** shows what Search Console says about `https://isabisystems.com/`.
- **Logo:** puts the current ISABI logo on the Google Business Profile, once, after you confirm it.

Find it in THEO under **Settings & Usage**, **Google**. Until setup is finished, that section offers the same two jobs by hand: save the logo, open Google's instructions, copy the homepage address and open Search Console.

The relay's rules are in `theo-hub/docs/google-relay-contract.md`.

## One-time setup (about 10 minutes, on the PC)

Only the account owner can do these steps. Use the Google account that manages the ISABI Business Profile and Search Console. In Google's Personal mode only the account that creates the project can ever connect.

1. Open [Google's Personal mode page](https://console.cloud.google.com/auth/overview/personal) and check that the right account is selected at the top right.
2. Create a new project, for example `isabi-theo`. Personal mode is chosen once per project and cannot be changed later. It needs no app review, shows no "unverified app" warning, and the sign-in does not lapse after 7 days.
3. Application type: **Web application**. Authorized redirect URI, exactly:

   ```
   https://theo-edge-relay.husseinbdeir.workers.dev/google/callback
   ```

   Leave the JavaScript origins empty and the AI agent box unticked.
4. Keep the window that shows the **Client ID** and **Client secret** open. Google shows the secret only once. Do not paste it in a chat.
5. In the same project turn on the [Google Search Console API](https://console.cloud.google.com/apis/library/searchconsole.googleapis.com).
6. In your own PowerShell window run the line below. It asks for the client ID, then for the secret, which stays hidden.

   ```powershell
   & "$HOME\bhfirms\theo-hub\cloudflare-relay\google_setup.ps1"
   ```

7. On your phone or PC open THEO, **Settings & Usage**, **Google**, and connect the homepage check. You need the 6-digit THEO code from Authenticator. On an iPhone Google opens in Safari. Come back to THEO to finish.

## Turning on the logo

Google approves each project for its Business Profile APIs by hand. [Its conditions](https://developers.google.com/my-business/content/prereqs) include a verified profile that has been active for at least 60 days, and a request sent from an email that is an owner or manager of the profile.

1. Copy the **Project number** from the project's dashboard.
2. Send [Google's request form](https://support.google.com/business/contact/api_default) and choose **Application for Basic API Access**.
3. Google answers by email. The project is approved when its Business Profile quota reads 300 requests a minute. A quota of 0 means not yet.
4. Turn on these APIs in the project: **Google My Business API**, **My Business Account Management API**, **My Business Business Information API**.
5. Run this in your own PowerShell window:

   ```powershell
   & "$HOME\bhfirms\theo-hub\cloudflare-relay\google_setup.ps1" -KeepClient -Capabilities search,business
   ```

6. In THEO choose the logo under **Google** and accept the extra permission. Google words it as managing your Business Profile. THEO uses it only for the logo.

If the approval takes long, change the logo by hand from the same section. THEO is not needed for that.

## What to expect afterwards

- "Google accepted the file" is not "live". Google can take 24 to 48 hours to show a new logo. Use **Check again**.
- If THEO says it had no clear answer, do not send the logo again. **Check again** reads the profile and settles it.
- The icon beside search results is separate from the profile logo. It comes from the website, which already has the new icon. Google can take [days to weeks](https://developers.google.com/search/docs/appearance/favicon-in-search) to pick it up. A recent crawl date does not prove that the icon changed. You can ask for a new crawl in Search Console with **Request indexing**. THEO cannot do that step.

## Turning it off

| To | Do |
| --- | --- |
| Remove the account | **Disconnect** in THEO. It works at once, even if Google cannot be reached. THEO then keeps trying for up to 7 days to cancel the permission at Google |
| Stop the feature for everyone | `google_setup.ps1 -Off`. Disconnect keeps working |
| Cancel from Google's side | [Third-party connections](https://myaccount.google.com/connections) in your Google account |
| Replace the client secret | Make a new secret in Google, then run `google_setup.ps1` again |

## For maintainers

- **Release order:** relay first (`theo-hub/cloudflare-relay/deploy_edge_relay.ps1`), then THEO. Without the Google settings the relay answers `configured: false` and the app shows the manual steps. An older app ignores the new relay paths, and a newer app with an older relay shows the manual steps.
- **Rollback:** run `google_setup.ps1 -Off` first. To take the section out of the app, release THEO without it. Do not put back a relay from before the `v4` migration: Cloudflare refuses a relay without the `TheoGoogleRoom` class once it exists. Fix forward and keep the class exported.
- **Never replace `GOOGLE_STORAGE_KEY` while an account is connected.** The saved sign-in becomes unreadable, and the owner has to connect again.
- **Tests:** in `theo-hub`, `node test/google-connection.test.cjs` and `node test/google-route.test.cjs`. In `theo`, `node test/google-connection-ui.test.cjs` and suite check #161. `test/google-contract.json` here and `test/fixtures/google-contract.json` in `theo-hub` must be the same file.
