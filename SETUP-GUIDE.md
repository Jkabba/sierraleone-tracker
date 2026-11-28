# Sierra Leone Sky & Sea – setup guide

A free, live map of planes and ships around Sierra Leone, ready to share in a WhatsApp Channel.
It costs nothing to run: no server, no accounts with data providers, no access keys.

## What's in the folder

| File | What it does |
|---|---|
| `index.html` | Live planes map and list (the main page people land on) |
| `ships.html` | Live ships map (from VesselFinder) and ship look-up links |
| `about.html` | Explains where the data comes from and its limits |
| `planes.js`, `geo.js`, `style.css` | The workings – no need to touch these |

## Put it online (about 10 minutes, free)

I recommend **Cloudflare Pages**: it is free, fast in Africa, and has no limit on visitors.

1. Create a free account at **dash.cloudflare.com/sign-up**.
2. In the left-hand menu choose **Workers & Pages** → **Create** → **Pages** → **Upload assets**.
3. Give the project a name, for example `sierraleone-tracker`. This becomes your link:
   `https://sierraleone-tracker.pages.dev`
4. Drag the whole **sl-tracker** folder (or the zip file) into the upload box and press **Deploy site**.
5. Open the link on your phone to check it works.

To update the site later, open the project and choose **Create new deployment**, then upload the folder again.
The link stays the same.

*Alternative:* GitHub Pages also works for free. Create a public repository, upload the files,
then go to **Settings → Pages** and choose the `main` branch.

### Optional: your own web address

In Cloudflare you can buy or connect a domain (around $10–15 a year) under the project's
**Custom domains** tab, so the link reads, for example, `sltracker.com`.

## Share it in your WhatsApp Channel

Post the link and pin the message. Suggested text:

> ✈🚢 **Live: planes and ships around Sierra Leone**
> See every aircraft and vessel being tracked in our skies and waters right now – where they
> are coming from, where they are going, and who operates them. Updated every few seconds.
> 👉 https://sierraleone-tracker.pages.dev
> Tap a plane or ship on the map for details.

WhatsApp will show a preview card using the page title and description.

## What people will see

**Planes** – flight number, airline or operator, departure and destination airports, aircraft type,
registration and country, altitude, speed and heading, plus a photo when one is available.
Green = inside the Sierra Leone area, grey = nearby, red = signalling an emergency.
The page also keeps a list of aircraft that entered the Sierra Leone area in the last 24 hours
while it was open on that phone.

**Ships** – name, type, flag, size, speed, course and declared destination (tap a ship on the map).
For owner and operator, people can use the Equasis link on the ships page.

## Known limits

- **Coverage:** there are few volunteer receivers in West Africa, so some planes – especially
  low-flying ones – and ships far offshore will not appear.
- **Switched-off signals:** military aircraft and some vessels (including illegal fishing boats)
  turn their tracking off.
- **Routes** are matched by flight number; reliable for airlines, often missing for private,
  cargo and military flights.
- **Costs and values** (fares, freight charges, cargo value) are not broadcast by any plane or ship.
- **Outlines** of Sierra Leone's land and sea area on the map are approximate.

## Improving it later

- **A rooftop receiver in Freetown** (about $100: a Raspberry Pi plus a radio dongle and aerial)
  sharing to adsb.lol would greatly improve local plane coverage, and the map would pick it up
  automatically.
- **Heavy traffic:** if the site becomes very popular (tens of thousands of views a month),
  switch the background map to a provider with a free key, such as MapTiler, to respect
  OpenStreetMap's usage policy. It is a one-line change in `planes.js`.
- **Automatic summaries or alerts** for WhatsApp would need a small server (roughly $5 a month).
