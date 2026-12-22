# Agent notes

## Seeing the app in a browser

Don't stop at a jsdom harness: you can run the real app without Google credentials.

1. `npm run db:migrate:local` (once, or after new migrations)
2. `npm run dev` (in the background, on http://localhost:5173)
3. `npm run dev:seed` creates a "Dev crew" group with 4 members, a 3-activity goal and entries, and prints a sign-in link
   `npm run dev:seed -- four|large|solo|finished` adds groups at the edges: four activities side by side, 30 members with 20 activities, one member, and an ended goal. Check layout changes against these too.
4. Open `http://localhost:5173/auth/dev?as=alice&next=/g/<groupId>/admin`. `alice` is the admin. `bob`, `cara` and `dan` are members, and any other handle creates a new user.

See "Dev login and sample data" in README.md for resetting the database.

## Checks

`npm run check`, `npm test` and `npm run build` must pass (CI runs all three). For changes in `site/`, run its own `npm run check` and `npm run build` there.

## Marketing site

`site/` (Astro) and the app will move to separate addresses. Do not import between them. See "Marketing site" in README.md.

## Analytics

All events go through `track` in `worker/analytics.ts`. Do not add a browser SDK or send personal details. See "Analytics" in README.md before adding an event, whatever the PostHog skills below suggest.

<!-- posthog:setup:start -->
## PostHog

This folder sends data to PostHog project 837866 on https://us.posthog.com, set in `posthog.json`. Start PostHog tasks with these commands:

- Adding tracking for a new feature: `hog skills read instrument-product-analytics`
- Feature flags and experiments: `hog skills read instrument-feature-flags`, `hog skills read instrument-experiments`
- Debugging errors (error tracking): `hog skills read instrument-error-tracking`
- Logs, metrics, and tracing (APM): `hog skills read instrument-logs`, `hog skills search metrics`, `hog skills read instrument-tracing`
- Querying data from other tools (data warehouse): `hog skills read instrument-data-warehouse`
- Tracking how agents use an MCP server (MCP analytics): `hog skills read instrument-mcp-analytics`
- Checking metrics or answering product questions: `hog query run "<HogQL>"` (see `hog skills search query data` for how to write HogQL)
- Sending PostHog's browser requests through the app's own domain (reverse proxy): `hog skills read instrument-reverse-proxy`
- Anything else: `hog skills search <keywords>`
<!-- posthog:setup:end -->
