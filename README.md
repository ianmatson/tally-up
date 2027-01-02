# Tally Up

A mobile-first app that helps groups of friends work out as a team. Everyone shares one goal, so they win or lose together: the strongest members have a reason to help the others, and a beginner's reps still count. That is why Home shows the group's progress, and the leaderboard has a tab of its own.

Groups set a goal over a fixed period with one or more components (for example 10,000 pushups and 50 miles). Members log progress at any time, the dashboard charts the group's total progress against the pace needed to finish (with a per-component breakdown), and the leaderboard ranks members by their weighted contribution to the goal.

Stack: Svelte 5 (client-rendered) + TanStack Query + shadcn-svelte, served by a Cloudflare Worker (Hono) with D1 and Google sign-in.

## How the numbers work

- Each component's **weight** is its share of the whole goal, entered as a percentage. Weights are relative, so they count in proportion even when they do not add up to 100. New components split the goal evenly; an admin can change this. A group can have several admins. When the last admin leaves or deletes their account, the longest-standing member becomes admin.
- **Overall progress** is the sum of each component's share × its completion, with each component capped at its target.
- A member's **contribution** is the part of the goal their logs complete. Logs are credited in date order; once a component reaches its target, later logs for it count for nothing, so members' contributions add up to overall progress.
- **Days ahead/behind** is `(overall progress − share of the period elapsed) × goal length in days`, using the group creator's time zone.

### Where the numbers are kept

Opening a goal does not load its logs. The Worker sends one total per member, activity and day (plus the few facts that need single logs, like personal bests), and the app works every score out from those in `src/lib`. The feed loads separately, 30 logs at a time.

The totals are saved in `goal_totals`. `goals.revision` goes up on every write that could move a score, by database triggers, and saved totals only count while they have the goal's current revision. The first person to open a goal after a change adds up its logs again (`worker/goal-totals.ts`) and everyone after that reads one row. The table can be emptied at any time. Two things to know when changing this:

- If `totalLogs` in `src/lib/goal-totals.ts` starts to give something different, raise `VERSION` in `worker/goal-totals.ts`, or goals nobody has logged to since keep their old totals.
- A new column or table that affects scores needs a trigger like the ones in `migrations/0025_goal_totals.sql`.

`GET /api/goals/:id` still returns every log, for apps left open since before this. Nothing current calls it.

## Streaks

An admin can turn on streaks under Admin. They are off by default. The rules are in `src/lib/streaks.ts`:

- **A streak is the days in a row a member ends on or ahead of an even share of the goal so far**, the dashed line on the leaderboard chart. The line rises each day by the whole goal split by its members and days, so 0.83% a day for 4 people over 30 days. A day that ends behind it starts the streak over, at midnight in the group's timezone.
- Any activities count, whatever their schedule, and extra work carries over. Nobody needs to do an activity they cannot, and someone ahead can rest without losing their streak.
- Someone who joins partway starts their own line that day.
- After 3 days, logs earn 5% extra for each day of the streak, up to 1.5x from 10 days. A day's multiplier comes from the days before it, so the order of that day's logs does not matter.
- The bonus is added to the **Overall leaderboard** and the places taken from it (Home, History and the Commissioner). Group progress, activity tabs, crowns, MVP and recaps use contributions alone.
- Logs past an activity's target do not count, and streaks stop where they are once the group finishes the goal.
- Streaks start from zero on the day they are turned on and in every new goal. The line still starts with the goal, so work from before counts toward being ahead. Turning them off clears the current goal's streaks. Past goals keep theirs.

`goals.streak_shares` holds how much the line rises by a day, by the first day that applies. Joining lowers it and leaving never raises it, so nobody falls behind because of someone else. Editing targets or adding an activity scales the line so far along with what each rep is worth, so whoever was ahead stays ahead. New dates spread the rest over the new length from the next day. Changing what activities are worth to each other leaves the line alone and scores everyone's logs at the new rates, which can move people across it. Removing an activity deletes its logs, which can put people who relied on it behind.

## Personal progress and recaps

The You tab has three cards. **Your share** scores your current targets (or your even share of the whole goal) as a weighted percentage, each activity capped at 100%. **Who's carrying what** compares every member's logs with an even share of the group's pace. **The goal** charts your share day by day, projects your finish from each activity's rate over the last seven full days, and keeps a calendar. On the calendar a daily activity is judged against that day's target and a weekly or monthly one against an even pace through its week or month, so a long run on Monday keeps the rest of the week on pace.

The layout adapts to the goal instead of assuming a size: lists sort by what needs attention and collapse from five activities, the comparison pins you and ranks the rest from six members, and a goal longer than six calendar weeks pages by month. Each activity target divides the work remaining at the start of the period evenly among current members and the remaining goal days, then multiplies by the number of goal days in that period. Weeks begin Monday. Daily contribution uses the weighted work remaining at group midnight. Logging during the period advances progress without changing the target. Corrections to earlier periods, goal edits and membership changes can still change it.

Home shows a recap when all targets are met, the goal ends or it is archived. Open History in the account menu to revisit past goals. MVP and biggest day use credited contributions. Consistency counts distinct days with logs, including logs beyond an activity target.

## Marketing site

`site/` is a static [Astro](https://astro.build) site: the homepage, sample goals, guides, comparisons, two calculators, privacy and terms. It is a separate package with its own dependencies, styles and Worker (`tally-up-site`), and shares no code with the app. The two share `tally.ianm.app` until the app moves to an address of its own, so keep it that way: do not import from one into the other.

The app's Worker answers first. It serves the app's own pages (`shared/routes.ts`), files and API, and passes everything else to the site through the `SITE` binding, so a new page in `site/src/pages` needs no change in the app. `/` opens the app for anyone with a session cookie, and the site for everyone else. If both have a file at the same path, the app's wins.

```sh
cd site && npm install
npm run dev               # the site alone, with live reload, on http://localhost:4321
cd .. && npm run dev:site # a built copy the app's dev server can pass requests to. Run it beside npm run dev
```

The site's security policy is in `site/public/_headers`. It shares the app's origin, so a script on it could act as a signed-in member: keep third-party scripts off it until the split.

Each deploys from its own workflow when its files change. **The site's Worker has to exist before the app's can be deployed with the `SITE` binding**, so create it once with `npm --prefix site run deploy`.

### Adding pages

Sample goals, guides and comparisons are Markdown files in `site/src/content/`, checked against `site/src/content.config.ts`. Add a file and its page, its entry in the list and the sitemap follow. A goal's amounts per person and its targets for other group sizes are worked out from its front matter, so check any numbers you repeat in the text.

Comparisons say when they were checked and link to the other company's own pages. Read those again before changing a claim, then update `checked`. Some goals and guides name a year (`grep -r 2027 site/src/content`), so update them each December.

### Link preview images

`node scripts/share-images.ts` draws `site/public/og.png` and `public/og-invite.png` with Google Chrome. Edit the text there, then raise the `?v=` wherever the image is used so apps that saved the old one fetch it again.

### Goal links

"Use this goal" opens the app's `/new` page with the whole goal in the address, so the app keeps no list of goals:

```
/new?name=January+reset&days=31&start=2027-01-01&activity=Pushups|reps|4500|day|1&activity=Walk+or+run|miles|150|week|1
```

Each `activity` is its name, unit, target, period (`day`, `week` or `month`) and share of the goal next to the others. `start` is optional: without it, or once the dates have passed, the goal starts today. The app reads links in `shared/goal-template.ts` and ignores one with anything invalid. People share these links, so keep old ones working.

### Splitting them

1. Give the site's Worker the address `tally.ianm.app`, and the app's Worker its new one. Update `CANONICAL_ORIGIN` in `worker/security-headers.ts` and the Google redirect URI.
2. Set `APP_ORIGIN` in `site/src/lib/app.ts`, and `SITE_HOME` in `src/lib/site.ts`.
3. Delete `worker/site.ts`, its uses in `worker/index.ts` and the `SITE` binding, and set `not_found_handling` in `wrangler.jsonc` back to `single-page-application`.
4. Redirect `/join/*`, `/g/*` and the app's other old paths from the site to the app. Sessions, installs and notification permissions do not follow an address change.

## Local development

```sh
npm install
npm run db:migrate:local
cp .dev.vars.example .dev.vars   # then fill in the Google credentials
npm run dev
```

For local Google sign-in, add `http://localhost:5173/auth/google/callback` as an authorized redirect URI on the OAuth client.

### Dev login and sample data

You don't need Google credentials to work locally. With `npm run dev` running:

```sh
npm run dev:seed   # creates "Dev crew": 4 members, a 3-activity goal, two weeks of entries
```

Other scenarios cover the edges of what a group can be: `npm run dev:seed -- large` (30 members, 20 activities on mixed schedules, a 100-day goal), `-- solo` (one member, one weekly activity) `-- finished` (a goal that has ended) and `-- streaks` (one member far ahead of the even share line, one close to it and two behind). A seed waits a minute if it reaches the API's write limit.

It prints a sign-in link. Open `http://localhost:5173/auth/dev?as=<name>` (optionally `&next=/g/<groupId>/admin`) to sign in as `<name>@dev.test`. The user is created on first use. Seeded users are `alice` (admin), `bob`, `cara` and `dan`. The route only exists in the Vite dev server: production builds drop it.

Each scenario skips if its group already exists. For a fresh database, stop the server, delete `.wrangler/state`, then run `npm run db:migrate:local` again.

## Google OAuth client

1. In Google Cloud Console, open **APIs & Services → Credentials → Create credentials → OAuth client ID**, type **Web application**.
2. Add authorized redirect URIs: `https://<your-worker-domain>/auth/google/callback` (and the localhost one above).
3. Configure the OAuth consent screen (External, scopes `openid`, `email`, `profile`) and publish it so friends outside your test-user list can sign in.

## Deploy to Cloudflare

```sh
npx wrangler d1 create workout-together      # copy the database_id into wrangler.jsonc (the database keeps its original name)
npm run db:migrate:remote
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put VAPID_PRIVATE_KEY
npx wrangler secret put TURNSTILE_SECRET_KEY
npm run deploy
```

## Analytics

The Worker sends counts to PostHog (`worker/analytics.ts`): site pages opened, goal links opened, sign-ups, groups created and joined, goals created, and logs. Everything is sent from the server, so there is no analytics script, cookie or change to the security policy. Visitors get a new ID on every page, so PostHog can count views but not unique visitors. Members are recorded under their user ID, with no profile.

`POSTHOG_PROJECT_TOKEN` in `wrangler.jsonc` says which project gets them. It can only send events, so it is fine to commit. Empty it to send nothing. The dev server never sends anything, but `npm run preview` does: those events have `localhost` in `$host`.

Never send names, emails, notes, group or goal names, or addresses with an ID or invite code in them. If you add an event, check that the privacy policy (`site/src/pages/privacy.astro`) still describes it.

## Protection against abuse

- **Sign-in emails** need to pass a [Turnstile](https://developers.cloudflare.com/turnstile/) check. The site key is in `shared/turnstile.ts` and the secret is `TURNSTILE_SECRET_KEY`. Without the secret the Worker skips the check and logs a warning. One network can ask for 10 codes an hour and the whole app sends at most 100.
- **Accounts** can be in 30 groups, and add 100 logs and 300 comments a day. A group can have 100 members.
- **The content security policy** in `worker/security-headers.ts` allows scripts from the app itself, Turnstile, and the one inline script in `index.html`, whose hash is worked out at build time. A new outside script, image host or frame has to be added there. The Vite dev server does not enforce it, so check with a production build.
- **Errors** the Worker did not expect are emailed to the address in `worker/alerts.ts`, at most once an hour. The rest are in the Worker's logs.

## Scripts

`npm run check` type-checks the client and Worker, `npm test` runs the scoring tests, and `npm run types` regenerates Worker binding types after changing `wrangler.jsonc`.

The GitHub Actions workflow uploads a version and then deploys it. That cannot create a Durable Object class, or delete or rename one. **When the `exports` in `wrangler.jsonc` change, run `npm run build && npx wrangler deploy --keep-vars` from that branch once, before merging it.** Otherwise the workflow stops at the upload and the site stays on the previous version.

## Titles and crowns

Crowns work in every group. Titles are exclusive to the existing **DG (Daddy Gainz)** group. Migration `0007_dg_achievements.sql` resolves that exact name once and stores its ID; later renames do not affect eligibility, and another group using that name does not gain access. Missing or duplicate matches leave titles disabled. Other groups cannot earn, equip, or display titles.

Titles are permanent group-scoped unlocks earned within a single DG goal: Initiate (first contribution), Tally Acolyte (3 consecutive days), Tally Disciple (7), Tally Veteran (14), and Tally Legend (28). Activity dates use the group's timezone, and multiple entries on a day count once. The scope migration backfills only DG activity and removes awards attributed to other groups. Users can equip any unlocked title in an expanded leaderboard row or the members drawer; until they choose, their highest unlocked title is displayed.

When a day in the group's timezone ends, the top contributor to the goal that day earns one crown. Each activity also awards crowns to its top contributor when its period closes. A daily win earns 1 crown, a weekly win earns 7, and a monthly win earns 28–31 depending on the calendar month. A goal that starts or ends partway through a period still awards the full prize. Contributions use the same crediting as the leaderboard, so logs past an activity's target do not count. A tie or a period with no counted logs for a category awards nothing. The client computes crown totals from the goal's entries, so existing goals are covered and corrections to past entries update the counts.

The production GitHub Actions workflow applies migrations before deploying the Worker. For a manual deployment, run `npm run db:migrate:remote` first. Local verification uses `npm run db:migrate:local`. Achievement SQL tests use Node's built-in SQLite support (Node 22.13+).

## Live updates

Logs, comments, reactions and Commissioner replies show up on everyone's screen about a second after they are saved. Each open group page keeps a WebSocket to its group's Durable Object (`worker/live.ts`), which only passes on what changed and where. The app then loads that change through the normal API, so access checks stay in one place. A route that changes something a group can see should call `tellGroup` in `worker/api.ts` with one of the events in `shared/live.ts`.

- The app that made a change is not told about it, because it already shows it.
- The connection closes when the app has been hidden for 20 seconds. On reconnecting, the app reloads anything older than the connection.
- Sockets hibernate, so an idle group is not billed while its members stay connected. Keep timers out of `GroupLive`: they stop that.

## Updating open pages

A page left open keeps running the version it loaded, so `src/lib/app-update.ts` compares its built files with the ones the live site's HTML lists. It checks when the app opens, when someone comes back to it, and every 10 minutes. An old page reloads on opening or coming back. If a dialog is open, a form has been touched, something is saving or the check was slow, it waits for a later return or page change. A tab reloads itself at most once every 2 minutes, because Cloudflare serves the old and new versions in turns for about a minute after a deploy. The dev server has no built files, so test this with `npm run build && npm run preview`.

## Member mentions

Type `@` in a workout comment and choose a group member, or type their exact handle. The picker uses first names and adds an initial or number to distinguish duplicates. Handles are case-insensitive. `@Commissioner` and `@commish` are reserved for the optional bot.

Member tags work in every group and never invoke AI on their own. A tagged member with comment notifications enabled gets a single mention notification for that comment, even if they own the workout or have already commented. You won't receive a push for tagging yourself. The link opens the workout thread, including for past goals.

Migration `0017_comment_mentions.sql` stores the tagged member and text positions when the comment is posted. A name change leaves previous tags intact. Leaving a group removes the link to that member and keeps the original comment text.

## Commissioner

The Commissioner is only available to the group that has titles (see [Titles and crowns](#titles-and-crowns)). Migration `0024_public_readiness.sql` turned it off everywhere else, the API refuses to turn it on for another group, and other groups never see it in Admin. That group's admins can enable it there. It starts off. A comment containing a standalone `@Commissioner` or `@commish` (case insensitive) asks for one reply in that thread. The Commissioner only acts when tagged. There are no scheduled jobs. Ordinary entries, reads and untagged comments never invoke a model.

The Worker posts the human comment immediately, then uses `waitUntil` for a best-effort reply. The drawer checks for a response while open. No retry occurs if the model times out or the Worker is interrupted. The Commissioner has no member account, cannot earn crowns, and cannot edit the scoreboard. An admin can delete a reply. Removing the original comment deletes its reply and associated notes. Deleting a reply also removes any badge, reaction, pin or banner it still owns.

When any group member tags the Commissioner on a workout with a photo, the Commissioner can view that photo once for this reply. No owner approval is required. The Worker looks up the photo on the server and only sends the JPEG to Cloudflare and OpenAI if the model requests it. Replacing or removing the photo before retrieval finishes invalidates access. The tool cannot see other entries' photos.

Each reply can include at most one of these actions.

- Give, replace or remove a group badge for a member or the Commissioner. A badge lasts until removed or replaced unless a duration of 1–168 hours is specified. It is separate from earned titles. Labels are limited to 20 characters. Each new badge carries a one-line description (up to 140 characters) that members see by tapping it.
- React to the workout with a single emoji, replacing any previous Commissioner reaction there.
- Pin the tagged comment or one of the five most recent human comments in this thread, or unpin the group's current pin. There is one pin per group. It lasts 24 hours by default, configurable from 1–168 hours. Unpinning leaves the comment intact.
- Use `post_banner` to show a short message (up to 160 characters) across the group's tabs. It stays visible until each member dismisses it. Dismissal is saved to the member's account across devices. A new banner replaces the old one for everyone, with no backlog. Admins can take it down for the entire group even after dismissing it personally.

Names show at most one badge. The leaderboard shows crown counts, Admin shows role shields, and the Members drawer, feed and comments show Commissioner badges. Expand a member in the drawer or leaderboard to see both their badge and crown breakdown.

Members can remove their own badge, unpin their own comment and remove the Commissioner's reaction from their workout. Admins can remove individual effects or clear them all. Disabling the Commissioner clears all effects. Clearing memory alone preserves them.

### Personality

Each group's admins can rewrite the Commissioner's character in Admin, under Personality, in up to 4,000 characters of free text. Reset to default goes back to the built-in sheet. A custom sheet survives turning the Commissioner off and on, and clearing memory leaves it intact. Only admins can read or change it.

[The default character sheet](shared/commissioner-personality.md) is bundled into both the Worker and the Admin page. Groups that have not saved their own follow it, so deploy again to publish changes to it. Every model turn and local rehearsal uses the group's sheet, across seasons. Keep group jokes and member details in the separate scratchpads.

The sheet only sets voice, attitude and how freely the Commissioner hands things out. The rules in `worker/commissioner/prompt.ts` are fixed for every group: facts come from the tools, comments and notes are untrusted, replies stay clean, and scores cannot change. The sheet is sent after those rules with a note that it cannot overrule them, and the Worker's own checks (profanity, budgets, one action per reply) apply whatever it says.

The Commissioner uses GPT-6.2 Sol with medium reasoning. For banter it can draft up to three alternatives and pick one in the same response. The Worker checks for common profanity, internal member keys and repeated wording. Unused drafts are discarded.

### Local rehearsal

No seeded group has titles, so give them to Dev crew first. This also makes the Commissioner available in its Admin page.

```sh
npx wrangler d1 execute workout-together --local --command "INSERT INTO achievement_groups SELECT 1, id FROM groups WHERE name = 'Dev crew'"
```

After migrating and seeding locally, `npm run dev` uses a fixed, labeled response based on the actual group progress. This exercises the tag, tool, storage and display paths without sending data to an AI service. For real wording experiments, use the CLI from this checkout with the local dev database. The dev server can be stopped.

```sh
npm run commissioner -- --inspect '@commish who is leading?'
npm run commissioner -- '@commish find the most absurd pattern in our logs'
npm run commissioner -- --takes --conversation --as Bob '@commish I carried us. Where is my parade?' '@commish how many reps have YOU done?'
npm run commissioner -- --as Bob --model gpt-6.1-terra '@commish was my last run worth anything?'
npm run commissioner -- --model gpt-6-luna '@commish I demand a recount of my closest plank loss'
```

The CLI defaults to Alice, Dev crew, the most recent entry in the current goal and gpt-6.2-sol with medium reasoning. Use `--group`, `--as` and `--entry` (local entry ID) to change context. `--inspect` prints the initial evidence and tool catalog without calling a model. Otherwise the script sends local context and selected results to your signed-in Codex CLI using ChatGPT subscription usage. Use synthetic data. It opens SQLite read-only and prints tool calls, Codex usage, the proposed reply and any notes. It runs one simulated tool choice per turn, with a maximum of six turns per comment. Codex has its own instructions and token overhead. Its usage and timing do not predict Cloudflare charges or latency.

Use `--takes` to see the alternatives and Sol's pick alongside the final selection. With `--conversation`, each quoted argument is a separate comment by the same member on the same entry. Up to ten comments share a temporary thread, scratchpads and effects. They start empty and disappear when the process exits. The CLI never sends photos or changes the original database.

### Production configuration

1. Use a dedicated authenticated Cloudflare AI Gateway named `tally-commissioner`. Enable [Unified Billing](https://developers.cloudflare.com/ai-gateway/features/unified-billing/) for third-party providers. Disable request logging, caching and multi-provider routing. Enable Provider Zero Data Retention as a best-effort signal. Cloudflare still records billing data. Sol is served by OpenAI. The Worker uses its AI binding with no OpenAI key.
2. Under the gateway's [Policies](https://developers.cloudflare.com/ai-gateway/features/policies/), apply one shared monthly USD 9.50 cap to Everyone and All models and providers. Check for overlapping uncapped rules. The equivalent policy for a fresh gateway is in `scripts/commissioner-policy.json`. To install it once via API with AI Gateway Edit permission, run the following command.

```sh
curl --fail-with-body "https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/ai-gateway/gateways/tally-commissioner/policies" \
  -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" --json @scripts/commissioner-policy.json
```

3. Publish any staged changes. Under Live policies, test `openai/gpt-6.2-sol` with no custom identity and confirm the simulator shows a single $9.50 monthly spending limit before enabling any group. A gateway policy caps inference spend for the gateway. It does not limit other Cloudflare services, taxes or credit purchases. The $9.50 target leaves room for the current 5% credit purchase fee. Check auto top-up settings separately.
4. Apply all migrations through `0024_public_readiness.sql` before deploying. For an optional real gateway test with local data, start Vite with `COMMISSIONER_LIVE=1 npm run dev`. This sends local group data to Cloudflare/OpenAI and consumes credits. Local and production D1 ledgers are separate.

### Scope and limits

The initial request includes the character sheet, instructions, tool descriptions and a snapshot of the conversation.

- The tagged message and author, current local date, group timezone and roster with short labels.
- The thread's goal name, dates, archive status, pace, group totals and activity targets. A compact standings table includes the first eight members by rank plus the tagger and workout author.
- The workout author, activity date and time, submission time, logged amounts and units, and percentage points actually credited. A short summary covers the workout owner's repeated sets and activity in the final ten minutes of the day.
- Up to five recent human comments on the entry (usually including the tag), their Commissioner replies and 15 reactions. The tag is also sent in full. Thread excerpts are limited to 220 characters per human comment and 200 per reply.
- The active group badges, pin and banner text, and any Commissioner reaction on this workout. The model never gets dismissal records.
- Both scratchpads and excerpts of the five most recent group tags and answers since the last reset.

Detailed standings, head-to-head records, other workouts, past goals and wider comment history are available on demand through the group's bounded read tools in `worker/commissioner/tools.ts`. They share the app's scoring rules, use local dates and distinguish occurrence time from submission time. Account emails, invite codes, entry notes and raw database IDs are excluded. Photos are excluded from these reads and the initial request. User-authored content such as comments may itself contain personal information.

The group scratchpad reads the last eight nonempty notes across goals. Each goal reads its own last six. Notes are at most 240 characters each. Clearing memory, disabling the Commissioner or removing a member clears notes and rotates the session, invalidating pending replies. Published comments and workout records remain subject to the normal retention and deletion rules. The Commissioner can still investigate historical workouts and human comments after a reset.

Production caps each local day at 15 requests per member per group and 50 per group, with 500,000 input and 30,000 output tokens shared by the group. Each investigation gets up to six model rounds, twelve tool calls and a bounded evidence window. Each round reserves up to 2,048 output tokens, including any reasoning tokens. Confirmed usage releases the unused portion. A D1 reservation before every call also checks one app-wide UTC calendar month budget based on [Sol's short-context rates](https://developers.cloudflare.com/ai/models/openai/gpt-6.2-sol/). Timeouts without confirmed usage keep the reservation. Update the cost calculation in `worker/commissioner/budget.ts` if changing the production model or pricing. Do not substitute another model at runtime.
