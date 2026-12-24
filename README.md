# Pop Up

A map of what's on in Lagos (and other Nigerian cities) tonight, this weekend and beyond.
Tap a pin for the flyer, tickets and socials, then get there with Uber, Bolt, inDrive or Google Maps.

Live: https://popuplagos.vercel.app

## What it does

- **Map first.** Events as pins on a 3D map, filtered by day (right now, today, the next 7 days) and by type.
- **Collected automatically.** A server bot (`api/_collect.js`) gathers real events every few days:
  - Google Events results for Lagos (via SerpApi)
  - Eventbrite: public Lagos and city listings, plus every organiser behind them (official API)
  - Ticketmaster, where it has coverage
- **Exact pins.** Venues come from the event source, or from a built-in directory of about 70,000 Lagos places
  (`api/lagos-venues.json`, from Overture Maps). When a venue can't be found it is listed without a pin rather than placed wrongly.
- **Get there.** Uber opens with the drop-off filled in; Bolt does too on iPhone. Bolt and inDrive open the installed app on Android, with the address copied.
- **Post your own event**, with a deal or promo code. Posts are stored on the device (IndexedDB), or shared through Supabase when it's set up.
- **Search, deals, "Pick of the day"**, and a front page of tonight / this weekend / free events.

## Stack

Plain HTML, CSS and JavaScript, no build step. MapLibre GL for the map.
One Vercel serverless function (`api/index.js`) serves `/api/*`. Optional Supabase for shared posts and accounts.

## Run it locally

```
node server.js
```

Then open http://localhost:5173. Copy `.env.example` to `.env` and fill in the keys you have; without them the app shows labelled sample events.

## Deploy

```
vercel deploy --prod
```

Add `SERPAPI_KEY` and `EVENTBRITE_TOKEN` as Vercel environment variables (`vercel env add`).

## Data and credits

- Map tiles: OpenStreetMap contributors, OpenMapTiles, Esri / Maxar imagery
- Places: [Overture Maps Foundation](https://overturemaps.org), CDLA-Permissive-2.0. Rebuild with `scripts/build-venues.mjs`
- Events link back to their original ticket pages
