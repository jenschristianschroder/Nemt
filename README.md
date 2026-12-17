# Nemt

Danish dinner planning for a mixed-diet household. Next.js 16 App Router, TypeScript, PostgreSQL and a standalone PWA. No paid services are required to run the local version. Use Node 24 and npm. The original visual proposal is in [design](design/mobile.jpg) with the [weekly layout](design/desktop.jpg). The final build has [screenshots](design/implemented/) and a [verification record](VERIFICATION.md).

## Try it locally

```sh
npm ci
npm test
npm run build
npm run preview
```

Open http://localhost:3000. The private preview script starts a development-only PGlite database on loopback port 5645 with files in .preview-db, applies the migration and serves Next on port 3000. Keep it on a trusted machine. The database listener is for local testing only. Do not deploy the preview command or that directory. For frontend development alone, use npm run dev. Without DATABASE_URL the app runs with device-only storage and no account services. The service worker runs in production over HTTPS or localhost.

## First use

* Start with I aften. The first visit provides a sample Monday–Sunday week and relationship labels, with pasta on the current Copenhagen day. These are editable examples. Open Min husstand by tapping the portrait. Rename the residents and regular guests, confirm diets and complete allergy information. Blank allergy fields are unconfirmed. Select Opret login to save the local plan as a household. Use a unique username and a password of at least ten characters.
* Use Invitér til husstanden for a private single-use code valid for 48 hours. Each additional family member opens Opret login, chooses their own credentials and enters the code. Joining replaces their device-only plan. Use Log ind on further devices. Accounts grant access to the whole household. Guest profiles confer no access. There is no password recovery or membership administration UI.
* In Madplan, choose **Planlæg aftensmad**. Use a shortcut or choose **Fra** and **Til og med** for one to 31 consecutive dates. **Vælg for alle** sets diners for the selected evenings. Tap a day's portraits to adjust just that dinner or add guests. Clear a checkmark to skip dinner. For an existing meal, **Ingen middag** removes it and its ingredient needs when you save. **Behold retten** leaves the existing meal alone. The planner preserves locked dishes, parties, linked leftovers and cooking in progress.
* Choose **Se forslag** to review. Swap and lock dishes or return to **Ret dage og deltagere** to adjust your selection. Each optional AI request covers up to seven unlocked dinners in the selected group. Only **Gem madplan** saves the draft. The week arrows in Madplan and Indkøb let you move between weeks in a longer plan. Tap **Ingen middag** on a skipped date to add a meal later.
* Tap a date for attendance, separate extras, tasks, leftovers or Middagsselskab. Party date is the selected calendar day. Set time, allowance and optional budget, add courses and edit participation. Timing is estimated. A party with a starter serves the main 30 minutes later, then dessert 40 minutes after the main. Check oven capacity and all allergen information yourself. Meal roles and avatars are independent of login identity.
* Indkøb defaults to REMA 1000 in person as a changeable example. Select another store and shopping method under Butik og priser. Tap the three dots to edit stock allocated to this week, purchased quantity, pack, product and price. Scale and check off in the same unit, including drained weight. Event filters show that event's needs and remaining purchases for the whole week to avoid double counting. Keep a second tab closed while shopping offline. Local storage contains the household data for offline use. Use trusted devices and log out when finished on shared devices.
* On iPhone, visit the HTTPS deployment in Safari. Choose Del → Føj til hjemmeskærm and open the new icon. Log in again if the standalone app has separate storage. Let the online app finish loading once before shopping offline. The cooking timer uses a saved absolute deadline. There are no background alerts. After a disconnection, keep the app open online for sync.

## Automated deployments

See [DEPLOYMENT.md](DEPLOYMENT.md) for the live project configuration, Actions secrets, PR previews, production deploys, rollback and branch protection.

## Vercel Hobby and Neon Free

1. Use a **private, noncommercial** Vercel Hobby project and a dedicated Neon Free Postgres project in AWS Frankfurt (aws-eu-central-1). Keep Neon's scale-to-zero enabled. Project functions use fra1 from vercel.json. Check the provider dashboards for current quota before provisioning. No upgrade or credit purchase is part of this setup.
2. Copy .env.example to .env.local. Keep it private. Set DATABASE_URL to the Neon **pooled** TLS connection string, with a direct TLS connection in MIGRATION_URL for migrations. Use a dedicated database and restrict credentials to this project. The migration is additive. Run npm run migrate from a trusted terminal. This applies new files under db/migrations in order and upserts the recipe catalogue from lib/recipes.ts. Back up before changing a populated database. Keep existing recipe indices stable.
3. The GitHub Actions workflow deploys with Node 24, the Next.js preset and the Vercel build command from vercel.json. Configure DATABASE_URL and MIGRATION_URL as production-only sensitive variables. Use a separate Neon project for previews. Set APP_ORIGIN to the final HTTPS origin without a trailing slash only when ready to test Goma sign-in. Redeploy after variable changes. Keep .preview-db off Vercel.
4. Test accounts, guest changes and offline resync on the production origin before relying on them. Registration currently creates independent households. For public URLs, restrict access to the family before adding credentials or personal data. There is no email verification or recovery flow. No secrets belong in public variables or source control.
5. The [Hobby limits](https://vercel.com/docs/plans/hobby) checked for this build include 4 CPU hours, 360 GB-hours of provisioned memory, 1 million function invocations, 100 GB fast data transfer and 10 GB fast origin transfer per included period. This is a small household design with static WebP assets, no scheduled jobs, no always-on production server and a maximum three database connections per Node pool. Signed-in visible clients poll every 30 seconds. Close idle sessions to allow the database to suspend. Monitor both dashboards. Quotas can change. See [Neon and Vercel](https://neon.com/docs/guides/vercel-overview) and the [Next.js PWA guide](https://nextjs.org/docs/app/guides/progressive-web-apps).

## Configuration

| Variable | Use |
| --- | --- |
| DATABASE_URL | Pooled TLS PostgreSQL URL for family sharing and auth. No browser exposure. |
| MIGRATION_URL | Direct migration connection required for Vercel releases. Local migrations can fall back to DATABASE_URL. |
| APP_ORIGIN | Canonical HTTPS site origin for Goma OAuth. Omit to keep the connector disabled. |
| OPENAI_API_KEY | Optional direct OpenAI API key with separately confirmed API billing. Leave empty until billing and consent are confirmed. |
| OPENAI_MODEL | Defaults to gpt-4.1-mini. Must support structured output on the Responses API. |
| OPENAI_DAILY_LIMIT | Defaults to 30 attempted calls per Copenhagen day, enforced per household and across the deployment. Set a lower limit or 0 to disable AI. The maximum is 30. |

The AI route uses server-side HTTPS directly to api.openai.com/v1/responses. No Vercel AI Gateway. Generation requires a user action, limits input and caps output at 600 tokens. It sends a recipe catalogue, relevant preference fields, selected meal information, the dates of dinners in the requested group and the user's request without login or profile names. Free text can contain sensitive data. Ask guests before sharing their dietary details. Output is [structured](https://developers.openai.com/api/docs/guides/structured-outputs), checked against allowed recipe IDs and reviewed by the user. Advice is informational. Ordinary edits and the local ranked recipe planner require no AI. Failed attempts count toward the ceiling. Token counts are recorded when returned. This is a request limit, not a financial guarantee. Use a provider spending policy too.

## Data and reliability

Postgres stores accounts, sessions, invitations, recipe metadata, usage, rate buckets, price history and optional connector credentials separately. Each household has a versioned, schema-checked JSONB document. People, attendance IDs, dated meals, course exclusions, extras, roles, cooking progress, pantry allocations, purchases, manual items, product matches, preferences and feedback live in that document. Weekly shopping lines and event associations are derived deterministically from the dated meals. Historical price snapshots and current product matches are distinct. A saved recipe references the versioned source catalogue by stable ID. A 480,000-character guard bounds household saves. There is no archival tool yet.

Authentication uses salted scrypt passwords, random HttpOnly SameSite session cookies with 30-day expiry, and hashed invite and session tokens. The API derives the household from the session and compares the submitted version under a row lock. Local edits persist in the browser. The sync client merges disjoint changes and prompts when the same value or array conflicts. Pending writes retry on connection, visibility and the foreground poll. This is a small-household sync model, without background push or multi-tab coordination. Informed manual conflict resolution and tests on real family devices are still needed.

## Supermarkets

* The internal list is authoritative. All methods are preferences, not assertions about local retailer availability. Unknown prices and fees remain unknown. Manual pack sizes and substitutions require user confirmation. Cost of consumption and cost of remaining whole packs are separate. A confirmed match must use the same usable unit. Check membership and expiry yourself. There is no automatic cheapest-basket claim.
* [Goma](https://goma.gg/ai-assistenter) documents hosted Streamable HTTP, OAuth, and personal use. Its [API terms](https://goma.gg/partner/api) require agreement for systematic or high-volume extraction. The app only offers individual user-requested lookups. [Coverage](https://goma.gg/saadan-virker-goma) varies by store. The adapter uses OAuth dynamic registration with PKCE and an account-specific short-lived access token stored server-side. Restrict database access. It only allows recognised read-only product search names. Unknown schemas fail closed. No Goma account was available to validate tool names, response language, product coverage or cart actions. Leave APP_ORIGIN unset until ready to test. No raw search result becomes a confirmed match automatically.
* Gennemgå indkøb offers a copyable, user-reviewed Goma request and links to the official Goma ChatGPT app and shops. This is a manual handoff. Goma documents a Nemlig link that adds matched quantities and a BilkaToGo link that shows products for manual quantity selection. Neither transfer was executed or verified. The app never submits a cart or order.
* [Salling](https://api.sallinggroup.com/) confirms a public developer programme. The supplied specification host was inaccessible here. Catalogue, stock and basket permissions remain unverified. [HandleMCP](https://github.com/NJohansen/handle-mcp) describes unofficial private website interfaces and retailer credentials. It is not used. No local MCP server is needed.

## Sources

Original generated food imagery in public/food and custom mark and portraits. DM Sans and Fraunces are distributed by Fontsource under their bundled OFL licences. Lucide icons use the package's ISC licence. All 12 recipes and component instructions were written for this app. Food handling guidance draws on [FoodSafety.gov](https://www.foodsafety.gov/keep-food-safe/4-steps-to-food-safety), the [cold storage chart](https://www.foodsafety.gov/food-safety-charts/cold-food-storage-charts) and the [Food Standards Agency rice guidance](https://www.gov.uk/government/publications/home-food-fact-checker/home-food-fact-checker). Ingredient tags and simple Danish term matching are a first screen only. Unrecognised allergies, packaged ingredients, substitutions and cross-contamination must be checked separately. Do not rely on the app to certify a safe meal.
