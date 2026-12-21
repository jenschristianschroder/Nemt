# Release verification

The checked build ran locally in the cloud workspace. No paid credentials or external carts were used.

## Household onboarding

Use synthetic accounts on a disposable migrated loopback server. Set `URL` to that server and `TEST_PG_PORT` to the disposable database port.

- Run `node tests/onboarding.cjs chromium` to create a household, edit the draft, check initial diners, join a reserved profile from another device and dismiss the welcome panel independently. The final account explicitly selects a sample week. Set `WEBKIT_EXE` and use `webkit` to run the same checks there.
- Run `node tests/household.cjs chromium` to exercise first-owner agreement and unlinked accounts after an upgrade. Use `node tests/household.mjs` to check invalid, cancelled, expired and concurrently redeemed invitations.
- `npm test` covers single-person households, generated profile IDs, empty plans, limits, invitation and setup separation, and compatibility with earlier sample and plan submissions.

## Password recovery

Run `npm test` and use a production build on a disposable, migrated PGlite database. Set `URL` to the loopback app and `TEST_PG_PORT` to the matching database port. Use synthetic logins only.

- `node tests/password.mjs` exercises confirmation of the current password, isolation between accounts, replacing and revoking codes, concurrent use of one code, all-device sign-out, connection cleanup, cancelled invitations, preferences and removed accounts.
- `node tests/password.cjs chromium` uses two mobile browser contexts. It checks that the code is shown once, stays out of browser storage and works from another device. It also checks a signed-in password change and the next login. Use `webkit` with `WEBKIT_EXE` for WebKit.
- Rerun `node tests/auth.cjs chromium`, `node tests/household.mjs` and the local mocked ChatGPT and Dot tests below. Do not copy passwords or recovery codes into logs or screenshots.

## Household roles and settings

Use synthetic accounts on a disposable loopback database. The HTTP and browser fixtures simulate account conflicts by updating their own test household. Set `URL` to the local Next server, `TEST_PG_PORT` to its local PGlite port and `WEBKIT_EXE` to the WebKit executable. Run `node tests/household.mjs`, `node tests/household.cjs chromium`, `node tests/household.cjs webkit` and `node --import tsx tests/dot.mjs`.

- Migration tests cover the old registration and invitation statements after expansion, late registrations, duplicate and absent profiles, sole owners, retained household data, permission cleanup and repeat runs.
- HTTP tests cover protected profile edits, opt-ins and private favourites, invitation expiration, cancellation, rollback, simultaneous redemption, owner agreement, simultaneous demotions, disabled connections and session revocation followed by a fresh invitation.
- Mobile checks cover owner and member controls, changing defaults, adding a resident without changing existing dinners, agreeing on the owner, assigning separate profiles, promoting an owner and discarding an offline purchase when a revoked login reconnects.
- In **Medlemmer og gæster**, change a resident to a regular guest and back. Archive a profile, verify it disappears from new dinner and activity choices, then restore it. Check that existing dinners, replies and activities keep the same person. Try removing access both with and without **Arkivér også profilen**.
- Use **Ret profiltilknytning** to correct a login and swap two residents. Check both logins after refresh. Roles, shopping preferences and private favourites stay with each account. HTTP tests also check stale requests, reserved profiles, reply consent and rollback when the profile does not match the login being removed.
- The ChatGPT and Dot tests use a local MCP client and simulated consent. AI workflow checks use mocked responses. Real devices and paid services remain outside these tests.

## Other checks

| Check | Result |
| --- | --- |
| Next.js production build and TypeScript | Passed with Node 24 and Next 16.5.2 |
| Database setup | Migration and recipe upsert passed against PostgreSQL via PGlite with the pg client |
| [Sign-in](design/implemented/login.png) | Chromium and WebKit tested missing and expired sessions, invalid credentials, registration, shared-device account changes, cross-tab logout, stale local storage and reconnection. |
| Flexible planning | [Date selection](design/implemented/planning.png) and [per-day diners](design/implemented/diners.png) checked at phone and desktop sizes. Chromium and WebKit passed skip and restore, cross-year planning, different diners per night, extra guests, rearranging recipes, simulated AI requests and sharing with an invited account. |
| Original seven domain tests | Passed. Monday/year boundary, six unique diners, portion scaling, vegetarian and guest exclusions, extras, purchased amounts, pantry, units, package rounding, incomplete prices, event aggregation, leftover allocation and concurrent merge/conflict cases |
| Nemt rename | Chromium and WebKit verified the header, browser title, manifest short name and recovery of pending edits for a verified account |
| Chromium and WebKit with iPhone 13 emulation | Passed cooking step and timer reload, three reusable guests added, one removed, profile retained, multi-course event creation, purchase/undo, manual addition, party filtering, account registration and invitation |
| Separate API sessions | Passed cross-household write denial, join by invitation and rejected stale write. Disabled OpenAI and Goma endpoints returned unavailable |
| Chromium offline | A fresh offline launch stays locked. An open session permits offline shopping and syncs to a second account on reconnect. |
| Responsive checks | Main tabs at 320, 390, 820 and 1440 pixels in Chromium and WebKit. No horizontal main overflow observed. WebKit at 320 px with 21 px base text, dark appearance and reduced motion passed a guest form keyboard test |
| Preview | Signed-out visitors see the login page. Anonymous family, Goma and AI requests return HTTP 401. Preview uses a separate database from production. |
| External checks | Goma resource and issuer discovery returned OAuth metadata. Anonymous MCP initialization returned HTTP 401 with the documented challenge. The Salling developer landing page responded. Salling specification access was blocked |
| Outstanding | No physical iPhone Safari, standalone home-screen install, actual iOS keyboard/safe area, live Vercel/Neon, billed OpenAI, authenticated Goma product lookup, retailer cart, store prices, checkout or real household-device test. Timing, ingredient/pack defaults and dietary metadata need family review |

## Weekly pantry

The production build and 72 automated tests passed locally. Chromium and WebKit ran `tests/pantry.cjs` against a disposable database with `tests/mock-responses.cjs` and the fake key `nemt-test`. The checks covered batch entry, separate purchased amounts, undo, a Sunday–Monday destination, optional guesses, a rotated synthetic shelf, metadata removal, an unreadable image, cancellation with delayed responses, narrow screens and enlarged text. Existing trip and quick dinner browser checks also passed in Chromium.

Physical iPhone camera, keyboard dictation and live OpenAI recognition still need verification. Use synthetic labels and test Safari and standalone mode with a dense shelf, a rotated image and an unreadable file. Verify that a skipped or closed scan leaves stock unchanged. AI is disabled on PR previews.

## Read-only dinner lookup

The production build, 80 automated tests and two migration passes ran locally. The official MCP client used three synthetic logins across two disposable households. Tests covered client discovery, issuer and resource checks, S256 PKCE, denied consent, code reuse, access renewal, refresh token replay, caller-specific tasks, skipped and unplanned dates, privacy, household isolation and revocation without changing family data.

The server checks ChatGPT's public client metadata over HTTPS. Browser tests intercept the callback locally. Chromium and WebKit phone layouts cover sign-in, approval and denial, status, revocation, clipboard success and fallback, enlarged text at 320 px and returning to the linked dinner through sign-in. The clipboard is simulated. A physical iPhone and live signed-in ChatGPT and Dot sessions remain unverified.

For a live check, follow the README with a synthetic Nemt household on an externally accessible deployment. Ask about a known meal, a skipped day and an empty date in ChatGPT and Dot. Check the last read in Nemt, then revoke and ask for a different date. Confirm a fresh lookup is denied. A client may still remember a previous answer.

## Read-only shopping lookup

The production build, 85 automated tests and two migration passes ran locally. An upgrade test seeded a pre-existing dinner grant before migration 005 and verified it retained dinner access without shopping permission. Summary tests covered a Sunday–Monday trip across New Year, reserved purchases, weekly pantry stock, pack rounding, parties, leftovers, manual items, skipped dates, fully covered meals and empty plans.

The official MCP client used two disposable households and three logins. A dinner-only login in the same family could still read dinner but received an OAuth permission prompt for shopping. Token renewal could not add shopping access. Combined grants, reduced permissions, strict date ranges, cross-household separation and unchanged household data were checked. Phone-sized Chromium and WebKit tests compared the returned weekend list with **Indkøb** after following the link through sign-in.

The live shopping tool still needs a check after deployment. Refresh the Nemt plugin in ChatGPT and reconnect using the combined consent screen. Ask for the same dates in ChatGPT and Dot, compare with the linked **Indkøb** list and check that no items were marked as bought.

## Dinner change checks

The production build, 89 automated tests and two migration passes ran locally. Migration 006 preserves existing grants. The official MCP client used three logins in two disposable households to check the initial result, repeated reads, a simultaneous save, later replies, an unrelated edit, resolution, invalid and future timestamps, household isolation and revocation. Tests also cover a recurring calendar event, equal and fractional portions, skipped meals, a missing cook and Danish midnight after the daylight saving change.

Chromium and WebKit phone checks covered the one-time Dot test prompt, the separate **Seneste tjek af ændringer** timestamp and two pending dates at 320 px with enlarged text. Opening a locked dinner preserved it. Assigning a cook updated the intended date only.

The local client cannot verify scheduled access on a live Dot. After release, refresh the plugin and follow the one-time test in the README. Check that the scheduled client can also reuse the returned timestamp on its next call before enabling any recurring alert. A failed call must leave the previous successful timestamp intact.

## Personal dinner replies

The production build, 93 automated tests and two migration passes ran locally. The previous grant retained read access without gaining reply permission. With three synthetic logins across two households, the official MCP client checked opt-in, changing profiles, stale proposals, simultaneous confirmations, clearing a reply, scope reductions and revocation. A confirmed answer updated the caller's entry once and fed the dinner change check. Saved meals, other replies, stock and shopping stayed intact.

Chromium and WebKit phone checks covered consent with and without a selected profile, the unchecked default, following a reply link, reviewing a change from three to two portions, keeping the dinner and turning off replies while retaining lookups. The Chromium multi-account sync checks passed.

After release, test the actual ChatGPT and Dot clients using a disposable household. Refresh the Nemt plugin and follow the README. Ask for a preview, decline it, and verify that no answer was saved. Ask again, confirm and check that only your own reply appears. Open the link to review the meal. Confirm that turning off replies still allows a dinner lookup.

## Repeat locally

Use an isolated database. The flow scripts create synthetic test households and only accept a loopback URL. Do not point them at production data.

```sh
npm ci
npm test
npm run build
npm run preview
```

In a separate terminal with Chromium at /usr/bin/chromium, Playwright WebKit and the appropriate system libraries installed, run the following. WEBKIT_EXE can override the default WebKit launcher.

```sh
mkdir -p ../scratch
export URL=http://127.0.0.1:3000
node --import tsx tests/dot.mjs
node tests/dot.cjs
node tests/dot.cjs webkit
node tests/auth.cjs
node tests/auth.cjs webkit
node tests/view.cjs
node tests/view.cjs webkit
node tests/planning.cjs
node tests/planning.cjs webkit
node tests/flow.cjs
node tests/flow.cjs webkit
node tests/access.cjs
```

On an actual iPhone, test initial and standalone sign-in over HTTPS, foreground resumption across a timer deadline, VoiceOver, Dynamic Type, text entry with the keyboard open, offline launch and cross-device reconcile. Confirm server price data and API usage only with intentionally configured credentials.

## Recipe variety and inspiration

Phone views with synthetic data show [creating a recipe](design/implemented/new-recipe.png), [choosing a favourite in a plan](design/implemented/weekly-favourites.png) and [swapping a dinner](design/implemented/swap-favourites.png).

Unit tests cover four-week history, distinct filtered AI choices, favourite ranking, feedback, all 100 main dishes, ingredient constraints, source URLs, portion scaling, timers, saved recipes and isolated household data. The mobile inspiration test uses an isolated PGlite database, a real signed-in local API session and a mock at the OpenAI transport boundary. It checks the inaccessible-link fallback, citations, an image upload, required ingredients, saving a favourite, locking one day in a week, a direct swap and the shopping list. It does not exercise real Facebook visibility or paid OpenAI services.

After building, start the isolated server in one terminal.

```sh
node_modules/.bin/pglite-server -h 127.0.0.1 -p 5648 --include-database-url --exit-after-run --run "npm run migrate && OPENAI_API_KEY=nemt-test node --require ./tests/mock-responses.cjs node_modules/.bin/next start -H 127.0.0.1 -p 3213"
```

Run the browser tests in another terminal.

```sh
export URL=http://127.0.0.1:3213 MOCK_RESPONSES=1
node tests/inspiration.cjs
node tests/inspiration.cjs webkit
node tests/recipe-edit.cjs
node tests/recipe-edit.cjs webkit
```

The recipe editor checks cover a custom ingredient and a catalogue item in one AI request, optional garnishes, undo, retry, late responses, preserving timers and manual edits, and saving a dinner separately from a cookbook version. Repeat the two recipe editor commands against an isolated server with `OPENAI_DISABLED=1` for the manual path. Vercel previews disable AI. Use the local mock to exercise the suggestions without sending data to OpenAI.

## Personal reminders and push

The extra checks below are local only. Use Node 24, a production build and disposable synthetic accounts. The preload intercepts the queue module before it can call Vercel. The worker test constructs a real encrypted request using synthetic keys and replaces network delivery.

```sh
node --import tsx tests/reminders.local.mjs
npm run build
export DATABASE_URL=postgres://postgres@127.0.0.1:5650/postgres
export NEMT_LOCAL_PUSH=1 VERCEL_REGION=fra1
node_modules/.bin/pglite-server -h 127.0.0.1 -p 5650 -m 8 --exit-after-run --run "npm run migrate && node --require ./tests/mock-reminders.cjs node_modules/.bin/next start -H 127.0.0.1 -p 3215"
```

In a second terminal, run the following against that server.

```sh
export DATABASE_URL=postgres://postgres@127.0.0.1:5650/postgres
export URL=http://127.0.0.1:3215
node --import tsx tests/push.mjs
node tests/reminders.cjs chromium
node tests/reminders.cjs webkit
```

The HTTP and database checks cover separate accounts, repeated jobs, permission changes, cancellation, provider errors, session removal and private lock-screen text. The browser checks use Chromium with a simulated permission prompt and PushManager, and narrow WebKit with iPhone installation guidance. Set WEBKIT_EXE to override the default binary. Live Vercel queue delivery and physical phone notifications require an opted-in production device.

## Browser security headers

The production build enforces CSP on the planner and OAuth authorization page. Each response has a unique script nonce and must stay uncached. Add any new HTML page to the matcher in `proxy.ts` and the checks in `tests/security-headers.mjs`. The offline page and service worker have separate static policies. All routes send HSTS for one year on the current host and a Permissions Policy that permits same-origin camera and microphone use. Development skips the nonce policy for hot reload.

CI runs the header checks through `tests/invite.local.mjs` on the disposable server. For browser coverage, run `node tests/auth.cjs` and `node tests/calendar.cjs` against a fresh loopback database with the mock Responses server described above. Set `AI_ACCOUNT_DAILY_LIMIT=50 AI_HOUSEHOLD_DAILY_LIMIT=50 AI_GLOBAL_DAILY_LIMIT=50` on that mock server only. The calendar fixture makes 32 extra mock calls. Both tests collect CSP violations across navigation. Verify photo selection, audio capture and offline relaunch on a supported phone before release.

For diagnostics, set `CSP_REPORT_ONLY=1` on an isolated preview and redeploy to observe page violations in browser developer tools. No reports are sent to a third party. Unset it and retest with enforcement before release.
