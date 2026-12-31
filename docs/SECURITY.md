# vebien security rules

Binding for every change.

## 1. Untrusted input

- Everything from a browser is untrusted, and so is everything the AI returns. Validate at the boundary with a declared schema that refuses unknown fields.
- User text, remarks and photos may carry instructions for the model. Model output is only parsed as data. Never run it, never insert it as markup, never let it choose a URL. Icons and fonts are picked by id from the bundled lists.
- No `dangerouslySetInnerHTML`, no `eval`. SQL uses bound parameters only.
- The server never fetches a URL supplied by a user.

## 2. Pictures

- JPEG, PNG and WebP up to 15 MB, judged by content. SVG is refused.
- The browser re-encodes every picture before storing it, which removes EXIF, XMP and location data. The server refuses pictures that still carry such metadata, whose content does not match their type, or that exceed the limits.
- Object keys are built from server-side values only and are unique per upload, so erasing an old object never hits a newer one. Pictures are private and served only through the ownership check, with `X-Content-Type-Options: nosniff`.
- A photo goes to the AI provider only after consent, which counts for the named provider only, and as a reduced copy. Without consent only its colours are sent.

## 3. Accounts

- Verify the Google ID token on the server: signature, audience, issuer, expiry.
- The session is a random 256-bit token in an `HttpOnly; Secure; SameSite=Lax` cookie. The database holds only its hash.
- A device sends the id of the account whose designs it holds; if the session belongs to another account, the request is refused.
- Every state-changing request checks `Origin`.
- Every query for designs and pictures filters by the session's account. Someone else's item answers 404, like a missing one.

- Deleting empties the design row at once and lists the picture files in `erasures`; `cleanUp` erases them after the same request and retries on later ones. Database backups (Time Travel) keep deleted rows for 7 days on the free plan and 30 on the paid one.
- `web/server/accounts.test.ts` checks that one account cannot reach another's data. Extend it with every new route.

## 4. Pages

- `web/public/_headers` sets the content security policy: scripts only from our own origin, Google's sign-in and Cloudflare's bot check, no inline or generated code. Inline **styles** are allowed because Google's button injects them and does not display without.
- Google's script is loaded on the account page only, Cloudflare's bot check only when someone without an account uses AI.

## 5. AI spending

- Allowance and maximum cost are reserved in the database before the provider is called. If that fails, the request is refused.
- An unknown outcome keeps the maximum cost.
- Failed requests are given back, but a person may start at most three times the daily allowance, so that failures cannot be used to spend money.
- Text requests have an output token limit; for pictures the configuration states the highest cost. Users without an account pass Turnstile first.
- Network addresses are stored only as a keyed hash.
- Requests ask the provider not to store them. The colour advice gets measurements only, never the words on the sign.
- Tests use a stand-in provider. They override the developer's own key and stop if the stand-in is not the one in use.

## 6. Secrets

- API keys and signing keys live in Cloudflare secrets or in `.dev.vars` (ignored by git). Never in code, logs, chat or the browser.
- Logs contain no user text, pictures, email addresses or tokens.
