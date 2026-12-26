# Open Watershed

An app for people who share a river. They post to the whole Earth, to their watershed or to their tribe, choose leaders together, plan gatherings, and trade in a market. It works in any phone or computer browser and can stand on the home screen like an app.

This is the open source copy of [Watershed Democracy](https://watersheddemocracy.com), made by Hydropunk LLC. Use it to run your own, or make it better for everybody.

**What is different from the original:** the name, the logo, the welcome letter, the terms, the privacy policy and the walls against robots and made up people. "Watershed Democracy" and its logo are not part of what is shared, so please give yours its own name and its own logo. This copy and the original never talk to each other. Nothing you do here changes the original.

## Try it on your computer

You need [Node.js](https://nodejs.org) 22 or newer, on Linux, a Mac or Windows. No accounts are needed.

```
npm start
```

The first start gets a database, the packages and a small pretend map, so give it a few minutes. Then:

1. Open the address it shows, with `/setup` at the end, and tap the button.
2. Emails do not leave your computer. They land in a pretend mailbox, and its address is shown too. Open the link you find there and make your account.
3. In your admin area, turn on "New people can join." Now other pretend people can come in, for example in a private window.

After that first start, `npm test` runs every test. The tests open a real browser, so first run `npm install -g playwright` and `npx playwright install chromium`.

## What is where

| | |
|---|---|
| `app/src` | what members see (React and MapLibre) |
| `app/server` | the server, one Cloudflare Worker |
| `app/db` | the tables and all the rules, in Postgres with PostGIS. Every rule about votes, leaders and limits lives here |
| `app/maps` | makes the map of all watersheds |
| `app/tests` | the tests |
| `app/src/words.ts` | every word in the app |
| `places.json` | your addresses and your email |
| `logo/water` | your logo |
| `standins` | the pretend services for your computer |

## Give it your name

1. Search and replace `Open Watershed` with your name.
2. Put your email and your addresses into `places.json` and `app/wrangler.jsonc`. In `app/server/settings.ts`, change the address the emails come from.
3. Put your own pictures into `logo/water`, with the same file names.
4. Write your own `app/pages/terms.html` and `app/pages/privacy.html`. The app does not go online before you do.

## Put it online

You need your own accounts at [Cloudflare](https://dash.cloudflare.com), [Supabase](https://supabase.com) or any Postgres with PostGIS, and [Brevo](https://www.brevo.com) for emails.

1. Make the real map: `node app/maps/build.mjs --real`. It downloads the HydroSHEDS data for you. This takes a while.
2. Choose a long password of letters and numbers for the server, and fill your database: `DATABASE="the owner's address of your database" DATABASE_PASSWORD="that password" npm run database`. Do this again before every new version.
3. In the folder `app`, sign in with `npx wrangler login`. Make the storage for the map with `npx wrangler r2 bucket create watershed-maps`.
4. Connect the two with `npx wrangler hyperdrive create open-watershed --caching-disabled --connection-string="postgres://wd_server:SECRET@HOST:5432/postgres"`, with your password instead of SECRET and the address of your database instead of HOST. Put the number you get into `app/wrangler.jsonc`.
5. Make a Turnstile box in Cloudflare for your address. It keeps robots out. Then choose your own limits in `app/db/015-walls.sql` and `app/server/walls.ts`. This copy starts with numbers that stop nobody, so without your own it is not ready for strangers.
6. `npm run secrets` lists the secrets and how to save them.
7. `npm run deploy testing` puts it online.
8. Open `/setup` on your address and tap the button. A link to make your own account comes to the email in `places.json`. In your admin area, turn on "New people can join."

`npm run deploy testing -- --dry-run` checks everything and sends nothing.

Taking money is optional. The app only answers the questions of a page on your own website, and that page is not in this copy. Without it, everybody joins for free.

## Licenses

The code is under the [GNU Affero General Public License 3.0 or later](LICENSE). In short: use it for anything, change it, even earn money with it. If other people use your changed version, also over the internet, you must offer them your changed code under the same license.

The data and parts of others keep their own licenses: the map uses HydroSHEDS, Natural Earth, OpenStreetMap through OpenFreeMap, and open terrain data. The credits inside the app must stay. The fonts are under the SIL Open Font License (`shared/FONTS-LICENSE.txt`), and the emoji are Noto Emoji.

Copyright 2026 Hydropunk LLC and contributors.

[How to make it better](CONTRIBUTING.md) · [Found a hole?](SECURITY.md)
