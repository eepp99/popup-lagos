# Pop Up — turning on real events and shared posts

Pop Up is set up for **Lagos** first. It works straight away with sample events placed in real
Lagos areas (VI, Lekki, Ikoyi, Yaba, Surulere, Ikeja…). The sample venues are made up.

In Lagos, real events come from **people posting** (organisers, promoters, venues, anyone).
That needs Supabase, section 2 below. Posting is quick: paste an event link
(Eventbrite, an organiser's site, Instagram…) and the app fills in the title, photo, date and
price where the page shares them. Some sites, such as Tix Africa, block automatic reading;
for those the link is still saved as the ticket link and the rest is typed in.

Ticketmaster (section 1) doesn't sell in Nigeria and only approves business accounts with a
company email. Skip it for Lagos; it's there for when you expand to the UK, US or Europe.

---

## 0. Real Bitmoji (Continue with Snapchat)

People tap **Continue with Snapchat** on their Profile, approve, and Pop Up shows *their own*
Bitmoji on their profile and as their "you are here" marker on the map.

Snap's rules for apps (developers.snap.com/snap-kit/app-review/bitmoji-use), in short:
- a Bitmoji is shown only to its owner (or someone they're talking to). So on Pop Up, other
  people, hosts and crowds appear as initials;
- don't change the Bitmoji art, charge for it, or use it in ads beyond showing the feature;
- Snap reviews the app before it works for everyone.

Steps
1. Go to **kit.snapchat.com** (Snap Kit developer portal) and sign in with your Snapchat account.
2. Create an app (call it Pop Up) and turn on **Login Kit** with the **Display Name** and
   **Bitmoji** scopes (also External ID).
3. In the app's OAuth settings, copy the **Staging** *Confidential OAuth2 Client ID* and its
   **client secret**.
4. Add this **Redirect URI**: `http://localhost:5173/auth/snap/callback`
   If the portal only accepts https, run a tunnel (for example `cloudflared tunnel --url http://localhost:5173`)
   and use `https://<your-tunnel-address>/auth/snap/callback` instead.
5. Under **Demo users**, add your own Snapchat username (up to 30 people can test before review).
6. In `.env` add:
   ```
   SNAP_CLIENT_ID=your-staging-confidential-client-id
   SNAP_CLIENT_SECRET=your-client-secret
   SNAP_REDIRECT_URI=http://localhost:5173/auth/snap/callback
   ```
   (SNAP_REDIRECT_URI must match step 4 exactly.)
7. Restart the server. It prints `Snapchat sign-in: on`.
8. When you're ready to launch, submit the app for review in the portal and switch to the
   Production client ID.

Never paste the client secret into chat, a screenshot or the app code; it lives only in `.env`.
Snap's brand guidelines ask for their official "Continue with Snapchat" button artwork; download it
from their brand kit and drop it in before launch (the current button is a plain yellow stand-in).

---

## 1. Real events (Ticketmaster) — for other countries later

Fills the map with real concerts, club nights, comedy, sport and theatre near the chosen place,
with photos and working ticket links.

1. Go to **developer.ticketmaster.com** and apply for an account (company email and business
   details required; approval isn't instant).
2. Open **My Apps**. A default app is already there. Copy its **Consumer Key**.
3. In the `Pop Up` folder, make a file called `.env` (copy `.env.example`) and put:
   ```
   TICKETMASTER_API_KEY=paste-your-consumer-key-here
   ```
4. Restart the server (`node server.js`). It prints `Ticketmaster: on`.

Notes
- The key stays on your server. It is never sent to people's phones.
- Free tier: 5,000 requests a day. The server caches each area for 5 minutes.
- Coverage is strongest in the US, Canada, UK, Ireland, Europe, Australia and New Zealand.
  Smaller local events won't be there; that's what people's own posts are for.
- Once real events are on, the sample events disappear.

---

## 2. Shared posts, sign-in and "I'm going" (Supabase)

Lets people sign in with their email, post events everyone can see, upload cover photos,
and tap **I'm going** (their avatar then shows up on the event for everyone). New posts
appear on other people's maps live.

1. Go to **supabase.com**, create a free account and a **New project**.
2. In the project, open **SQL Editor → New query**, paste everything from
   `supabase/schema.sql`, and press **Run**. This creates the tables, the security
   rules and the photo storage.
3. Open **Authentication → URL Configuration** and set **Site URL** to the address
   you open the app at, e.g. `http://localhost:5173` (add your real domain later
   under *Redirect URLs*).
4. Open **Project Settings → API**. Copy the **Project URL** and the **anon public** key
   into `config.js`:
   ```js
   window.POPUP_CONFIG = {
     supabaseUrl: "https://xxxx.supabase.co",
     supabaseAnonKey: "eyJhbGciOi...",
   };
   ```
5. Reload the app. Profile now shows a sign-in box.

Notes
- The anon key is designed to be public. The rules in `schema.sql` make sure people
  can only edit or delete their own posts and "going" taps.
- Sign-in emails come from Supabase's test mailer, which only sends a few emails an hour.
  Before launching, add your own email provider under **Authentication → Emails → SMTP**.
- Once Supabase is on, posts made earlier on this device (stored locally) are not moved over.

---

## Running it

```
node server.js
```
Then open http://localhost:5173. To try it on your phone, connect it to the same Wi-Fi and open
`http://<your computer's IP>:5173`. (Location and sign-in links need https on a real domain,
so for a proper phone test, deploy it.)
