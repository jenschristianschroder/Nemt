# Nemt deployments

GitHub Actions controls releases through [.github/workflows/checks.yml](.github/workflows/checks.yml). After verification, GitHub migrates production before deploying to Vercel. Disposable previews migrate during their Vercel builds. The native Git auto-deploy path is disabled in vercel.json. The CLI uses the project and team IDs in the workflow. No GitHub installation on Vercel is required.

## Production migration rollout

Before merging this change, confirm an existing household owner can sign in and invite residents. On an empty database, bootstrap the first household from a trusted, loopback-only local instance before publishing. Keep AI disabled during setup.

1. In GitHub Settings → Environments create **production-migrations**, restrict deployments to **main** and configure required reviewers. Store the direct production TLS URL as the environment secret **PRODUCTION_MIGRATION_URL**. Keep it out of repository secrets. Confirm the target is the existing production Neon endpoint and database `neondb`.
2. Remove **MIGRATION_URL** from Vercel production and any shared variables. Retain only the pooled TLS **DATABASE_URL** for the restricted **nemt_app** role. Confirm its DML and sequence grants and ensure it cannot perform schema changes. Use sslmode=require or verify-full. The build rejects an owner URL or a lingering migration variable.
3. Merge and approve the migration job. Only its migration step receives the direct credential. Failed or missing migrations block production publication. Migrations must remain compatible with the previous app because Vercel can still fail after they commit.
4. Check sign-in, invitations, quota responses and deployment logs. Rotate the former owner password, update the protected secret and retire older deployments that retain production credentials or allow open signup. Verify the next release with the rotated credential. Never roll back to a deployment containing a valid owner secret.

## One-time setup

Set the two deployment credentials in [GitHub Actions secrets](https://github.com/jenschristianschroder/Nemt/settings/secrets/actions). Use the secrets UI or the interactive commands below, without putting values in command arguments, files or chat.

* **VERCEL_TOKEN** from [Vercel tokens](https://vercel.com/account/tokens), limited to the jcschrod team. Used for preview and production deployments. Set an expiry and rotate before expiry.
* **NEON_API_KEY** from [Neon](https://console.neon.tech) under organization Settings → API keys → Create new → Project-scoped. Choose only **nemt-previews**. Only preview jobs need this key. [Project-scoped keys](https://neon.com/docs/manage/api-keys#create-project-scoped-organization-api-keys) require an organization admin. Personal keys can reach other projects, including production. When replacing a broader key, verify the preview with the new secret before revoking the old key.
* **OPENAI_API_KEY** is optional. Add it only for production AI suggestions with API billing enabled. See [OpenAI in production](#openai-in-production).

```sh
gh secret set VERCEL_TOKEN --repo jenschristianschroder/Nemt
gh secret set NEON_API_KEY --repo jenschristianschroder/Nemt
```

With a GitHub administrator login, run `bash scripts/protect-main.sh` once. The ruleset requires an up-to-date PR with a successful **Verify Nemt** check, blocks force pushes and deletion, and allows a solo owner to merge without a second reviewer. Check [rulesets](https://github.com/jenschristianschroder/Nemt/settings/rules) for active enforcement. Changes to workflows and scripts should receive particular scrutiny before merge. Limit write access to trusted maintainers. Anyone able to push arbitrary workflows to this public repository could exercise repository secrets.

## Operation

The workflow requests the Vercel environment explicitly and passes its expected name to the build as NEMT_RELEASE_TARGET. If Vercel selects a different environment, the Vercel build stops before publishing. For a brand-new project Vercel may require an initial production deployment before previews are available. Keep the environment checks enabled.

1. A branch push runs npm ci, tests, a type-checked Next.js production build and two migration passes on disposable PGlite. These checks use no provider secrets.
2. An owner-authored PR from this repository also deploys a preview. External PRs only run verification. The preview gets an isolated nemt-pr-N branch of the empty main branch in [nemt-previews](https://console.neon.tech/app/projects/purple-breeze-81292544). Never copy production data into this project. A branch is reused until the PR closes. Open the Vercel URL from the Actions summary. Use only synthetic data. Avoid sharing preview URLs publicly.
3. Closing or merging the PR runs cleanup using scripts from the default branch. The script checks the exact project, parent, name and ID and refuses protected or primary branches. Vercel retains deployment artifacts per project retention. The closed PR's app loses access to its database when cleanup succeeds. Re-run failed cleanup jobs after fixing credentials. Check Neon for leftover branches if a run was cancelled or a source branch was removed.
4. Pushes to main run verification then deploy production to [Vercel](https://vercel.com/jcschrod/nemt). Deployment runs are serialized per ref or PR. Re-run production from [Actions](https://github.com/jenschristianschroder/Nemt/actions/workflows/checks.yml) → Run workflow → main. Running on another branch only verifies it. Use this after setting the initial secrets. The workflow rejects obsolete main revisions. GitHub sends workflow failure notifications according to each person's [notification settings](https://github.com/settings/notifications).
5. Check the deployment summary and logs, open the production site signed out and check for **Log ind**. An anonymous request to /api/family should return HTTP 401 without household data. Verify an actual login and shared change before trusting family data to it.

## Credentials and regions

* [Production Neon](https://console.neon.tech/app/projects/damp-fog-37925090) uses main in AWS Frankfurt. Vercel uses fra1, Node 24 and the Next.js preset. Keep owner credentials in the protected migration environment. Never promote a preview to production.
* Preview credentials are generated for the dedicated preview project. Its direct URL is passed as a build variable, its pooled URL as a runtime and build variable. No OPENAI_API_KEY or Goma configuration is necessary. Stay on Hobby/Free. Preview branches count against the Neon quota. Close unused PRs before opening more. If a quota is reached, resolve it without purchasing capacity.
* When changing providers or accounts, update the workflow IDs, the production host guard in scripts/release.mjs and the preview project and parent guards in scripts/neon-preview.mjs. Keep Vercel system environment variables enabled. Do not select a production endpoint in a preview.
* Production registration requires a single-use invitation. Existing accounts keep access. Review existing owners and households before enabling AI.

## OpenAI in production

Only the production release step reads the optional GitHub secret. It passes the key over stdin to the Vercel CLI, which writes a sensitive production variable before deployment. A failed sync stops the release. Verification and preview jobs never receive the key. Deployment makes no OpenAI requests.

AI calls require authentication and household permission. Daily account, household and global request limits share the database across deployments. Review provider spending separately. See [limits and data sent to OpenAI](README.md#configuration).

* To rotate the key, update the GitHub secret, run the workflow on main, verify the release and revoke the old key at OpenAI.
* To disable AI, remove the GitHub secret and run the workflow on main. The new deployment sets OPENAI_DISABLED=1. Remove the stored production key in Vercel as well. For immediate revocation, revoke it at OpenAI since older deployments retain their configuration.

## Database changes and recovery

Add the next three-digit file in db/migrations, for example 002_index.sql. Never modify, delete or renumber previously applied SQL. Use plain transactional SQL without explicit BEGIN or COMMIT. The runner validates SHA-256 checksums under a PostgreSQL advisory lock, applies pending files and refreshes the recipe catalogue in one transaction. It can adopt the original idempotent 001 schema on its first run. The old application can still receive requests during deployment. Add fields first, switch code in a later release and remove obsolete fields only after rollback compatibility is no longer needed. Back up before any destructive change.

A failed build or migration prevents that release from being promoted. A later hosting failure can still leave committed schema changes in place. Fix forward with a new migration. For an urgent application regression, restore a previous compatible production deployment in Vercel and verify the production domain. That does not roll back Neon. After a Vercel instant rollback, check automatic domain assignment before releasing again. A Git revert must preserve the migration history.

For local verification use Node 24, npm ci, npm test and npm run build. Run npm run migrate only on an intended database. npm run preview is an isolated local preview with its own PostgreSQL files.

## Household rollout

1. Run [db/household-audit.sql](db/household-audit.sql) in a private, read-only database session before release and again immediately before activation. Keep results out of logs, issues and previews. Only synthetic households belong in previews.
   - Review every multi-login household for owner confirmation, even when all links are valid. The counts for conflicting and invalid links can overlap.
   - If `residents` is zero, resolve the missing resident with the household before activation. A valid guest link alone cannot satisfy the plan's requirement for a resident. Any resident ID will work in the activated app.
   - `residents_needed` estimates the minimum number of additional resident profiles. A unique link to a regular guest survives activation. All other logins need distinct resident profiles. For example, two logins sharing the only resident need one more profile. Confirm identities before creating or assigning profiles, even if the estimate is zero.
2. Deploy migration `010_households.sql` first. It adds roles, a membership identifier, personal settings and nullable invitation metadata. Only a sole login receives a provisional owner flag. The old application can still create accounts and invitations, and shared or missing links are untouched. This stage grants no new app permissions.
3. Deploy the activation release only after checking the audit. It rechecks current accounts under lock, assigns sole owners again, unlinks all sides of ambiguous or invalid links, clears mismatched reply permissions, enforces unique links and expires legacy codes. Ask everyone to sync pending edits before activation. Drafts created before membership identifiers existed cannot be safely resumed. Tell users to reload and request fresh codes. Keep the activated app and schema together. After activation, roll forward with a compatible build if a fix is needed.
4. In a multi-login household every login must confirm the same first owner. Never infer ownership from a name, profile ID, creation order or recent activity. A verified owner can associate existing unlinked logins with available profiles in **Indstillinger → Medlemmer og gæster** and add co-owners. No new registration is needed. Meals, calendar entries, replies and ratings stay with their original profile IDs.

The activation migration commits before the new deployment starts serving traffic. Its locks only protect the migration transaction. Pause writes from the previous deployment during this transition, including registrations and profile changes. Once the new version is serving, rerun the audit and investigate unexpected changes before resuming writes.

If an inactive login prevents agreement after activation, a trusted database administrator must verify the household and the intended owner through a known, independent contact, confirm their exact household and account IDs and record the authorization privately. With those IDs bound to `$1` and `$2`, run the statements below on one connection. Check that the selected account belongs to the household and that the update returns exactly one verified owner before committing. Otherwise roll back. Never run this recovery for a household with an existing owner.

```sql
begin;
select id from households where id=$1 for update;
select id, is_owner from accounts where household=$1 for update;
update accounts set is_owner=(id=$2), owner_vote=null
where household=$1
  and exists (select 1 from accounts where household=$1 and id=$2)
  and not exists (select 1 from accounts where household=$1 and is_owner)
returning id, is_owner;
-- After verification, commit or roll back the transaction.
```

## Personal reminders and Web Push

Migration 013 adds server-only tables for the application key pair, current devices and pending jobs. The server generates one VAPID pair per database at first use with `web-push`. The unique singleton row resolves concurrent first launches. Treat the database and backups as sensitive. The public key goes to the requesting browser only. Never copy production keys, sessions or subscriptions into previews. Losing the signing key requires re-enrolling browsers. The VAPID contact URL is the Nemt production origin.

The production deployment registers the private `queue/v2beta` consumer and a daily Vercel Schedule in `vercel.json`. The schedule publishes to `nemt-reminders` around 04:10 Europe/Copenhagen. The Hobby scheduling window is adequate for refreshing the next few days. Individual wake-ups use delayed queue messages with a longer retention interval. New subscriptions, preference updates, household edits and confirmed Dot replies also refresh the queue after commit. No scheduled GitHub Actions job is involved. Monitor [queue operations](https://vercel.com/docs/queues/pricing), function usage and Neon compute on their respective plans.

A queue message identifies a random job. When due, the worker verifies session, membership, profile, preferences, current events and quiet hours. Duplicate deliveries serialize on the job row. Push errors retry with backoff, with a five-attempt limit. Responses 404 and 410 retire obsolete subscriptions. The service worker fetches details through the signed-in session. An offline or changed browser receives generic wording if already-sent push reaches it. Taps open the dated meal or shopping list. The delivery time is best effort.

Push is disabled on preview deployments. After production rollout, use a consenting test device to check **Send testnotifikation** and a scheduled reminder with Nemt closed. Confirm that tapping opens the relevant plan, then check opt-out. A successful queue submission only confirms the service accepted the job.
