# Agent notes

## Seeing the app in a browser

Don't stop at a jsdom harness: you can run the real app without Google credentials.

1. `npm run db:migrate:local` (once, or after new migrations)
2. `npm run dev` (in the background, on http://localhost:5173)
3. `npm run dev:seed` creates a "Dev crew" group with 4 members, a 3-activity goal and entries, and prints a sign-in link
4. Open `http://localhost:5173/auth/dev?as=alice&next=/g/<groupId>/admin`. `alice` is the admin. `bob`, `cara` and `dan` are members, and any other handle creates a new user.

See "Dev login and sample data" in README.md for resetting the database.

## Checks

`npm run check`, `npm test` and `npm run build` must pass (CI runs all three).
