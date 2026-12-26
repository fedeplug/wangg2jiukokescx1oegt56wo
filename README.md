# WanderMe – things to do anywhere

Pick a place and a radius (1–100 km) to see **hikes, picture spots, bars and historical landmarks**, or tap **Inspire me** for the 5 most famous hikes, bars and picture spots within 500 km. It runs in the browser and installs like an app on phone and computer.

## Use it

Open the GitHub Pages address of this repository in Chrome (or Edge on a computer), paste your Google Maps API key, and press **Install** under *Settings* (⚙). WanderMe then gets its own icon and opens in its own window. The key and your saved places stay on the device.

- **Android:** Chrome → the Install button, or menu ⋮ → “Install and create shortcut” → “Install”.
- **Computer:** Chrome → the Install button, or menu ⋮ → “Cast, save, and share” → “Install page as app”. Edge: menu … → “Apps” → “Install this site as an app”.
- **iPhone:** Safari → Share → “Add to Home Screen”.

Installed copies update themselves: every time WanderMe opens with a connection, it loads the newest version from GitHub.

**Data sources**
| What | Source | Cost |
|---|---|---|
| Map, place search, bars, attractions ("purple" spots), landmarks, ratings, photos | Google Maps Platform | Free monthly allowance, then pay per use (key needed) |
| Marked hiking trails (trilhas) with length | Waymarked Trails (OpenStreetMap) | Free |
| Viewpoints, waterfalls, peaks, forts, ruins… | OpenStreetMap (Overpass) | Free (servers are sometimes busy) |
| Descriptions & photos for OSM places | Wikipedia | Free |

## Create the Google Maps API key (about 10 minutes)

1. Go to <https://console.cloud.google.com/> and sign in with your Google account.
2. Create a project (top bar → project picker → **New project**, e.g. "wander").
3. Turn on billing: **Billing** → link a billing account (a card is required; personal-scale use normally stays in the free allowance).
4. Enable these two APIs (**APIs & Services → Library**, search each, click **Enable**):
   - **Maps JavaScript API**
   - **Places API (New)**
5. **APIs & Services → Credentials → Create credentials → API key.** Copy it (starts with `AIza`).
6. Click the key to restrict it (important: the key is visible to anyone using the site):
   - **Application restrictions → Websites**, add:
     - `https://YOUR-GITHUB-USERNAME.github.io/*` (the GitHub Pages address of this repository)
     - `http://localhost:*/*` and `http://127.0.0.1:*/*` (for testing on your computer)
   - **API restrictions → Restrict key** → tick *Maps JavaScript API* and *Places API (New)*.
7. **Spending protection, do all three:**
   - **Billing → Budgets & alerts** → create a budget, e.g. €5/month, with email alerts at 50% / 90% / 100%.
     (A budget only *alerts*; it doesn't stop usage. The two caps below are what actually stop it.)
   - **APIs & Services → Places API (New) → Quotas** → set a per-day limit on *Text Search requests* (e.g. 40) and *Place Details requests* (e.g. 100).
   - In the app: **⚙ Settings → Max Google searches per day** (default 40). The app refuses to search past this.

### What a search costs
- **Explore** uses 1 Google query per switched-on filter (radius ≤ 30 km) or 4 per filter (larger radius). So a 100 km search with all 4 filters = 16 queries.
- **Inspire me** = 16 queries.
- Opening a **Saved** Google place = 1 query.
- Text searches that return ratings fall in Google's highest price tier, which has the smallest free allowance (around 1,000 a month at the time of writing). Check current prices at <https://developers.google.com/maps/billing-and-pricing/pricing> and keep the caps on.
- OpenStreetMap, Waymarked Trails and Wikipedia are free and don't count.

> The API key is **not** in the code. You paste it into the app the first time you open it, and it's stored only on that device.

## How to use
- **Explore:** type a place in the search bar (or **long-press the map**, right-click on a computer, to drop a pin), set the radius, choose filters, tap **Search**. Pins are colour-coded: green = hikes, purple = picture spots, orange = bars, brown = landmarks. Drag the bottom sheet up for the list; tap anything for photo, description and **Open in Google Maps** / **Directions**.
- **Inspire me:** pick a place, tap the button: top 5 hikes, picture spots and bars within 500 km, ranked by *rating × number of reviews* (rating weighted by log of review count, so famous places win; minimum 20 reviews).
- **Saved:** tap ☆ on any place. The list stays on the device.

## Work on it

Plain HTML, CSS and JavaScript, no build step. `docs/` is the app itself and is what GitHub Pages serves.

```
docs/index.html            app layout
docs/css/app.css           styles (light/dark follows the device)
docs/js/sources.js         data: Google Places, Waymarked Trails, Overpass, Wikipedia, ranking
docs/js/app.js             map, search, filters, bottom sheet, screens, favourites, install
docs/sw.js                 makes it installable; network first, so installed copies update
docs/manifest.webmanifest  app name, icons and id (keep "id": "./" so installed copies stay recognised)
docs/icons/                app icons
```

Settings and saved places are stored under names that start with `wander.`, from before the app was renamed WanderMe. Leave them, and the manifest id, as they are: changing them would make installed copies lose the key and saved places, or install a second time.

## Known limits
- Google's Text Search returns at most 20 places per query, so very dense areas show the best-known ones, not every bar.
- The public OpenStreetMap servers are sometimes overloaded; the app tries several and tells you if it couldn't load them (Google results still show).
- Trails come from routes mapped on OpenStreetMap: excellent in Europe, good in popular Brazilian areas, patchy in remote regions.
