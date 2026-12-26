# WanderMe – things to do anywhere

Pick a place and a radius (1–100 km) to see **hikes, picture spots, bars and historical landmarks**, or tap **Inspire me** for the 5 most famous hikes, bars and picture spots within 500 km. It runs in the browser and installs like an app on phone and computer.

## Use it

Open the GitHub Pages address of this repository in Chrome (or Edge on a computer), paste your Google Maps API key (see [Google setup](#google-setup)), and press **Install** under *Settings* (⚙). WanderMe then gets its own icon and opens in its own window. The key and your saved places stay on the device.

- **Android:** Chrome → the Install button, or menu ⋮ → “Install and create shortcut” → “Install”.
- **Computer:** Chrome → the Install button, or menu ⋮ → “Cast, save, and share” → “Install page as app”. Edge: menu … → “Apps” → “Install this site as an app”.
- **iPhone:** Safari → Share → “Add to Home Screen”.

Installed copies update themselves: every time WanderMe opens with a connection, it loads the newest version from GitHub.

**Data sources**
| What | Source | Cost |
|---|---|---|
| Map, place search, bars, attractions ("purple" spots), landmarks, ratings, photos | Google Maps Platform | Free amounts every month; WanderMe stays inside them (your own key) |
| Marked hiking trails (trilhas) with length | Waymarked Trails (OpenStreetMap) | Free |
| Viewpoints, waterfalls, peaks, forts, ruins… | OpenStreetMap (Overpass) | Free (servers are sometimes busy) |
| Descriptions & photos for OSM places | Wikipedia | Free |

## Google setup

Google wants a billing account with a card before the key works. But it gives every kind of request a free amount each month and bills only what goes beyond it. These steps keep WanderMe inside the free amounts. About 15 minutes, on a computer.

### 1. Account, project and billing
1. Open <https://console.cloud.google.com/> and sign in with your personal Google account.
2. If Google offers the **Free Trial**, take it. Google says nothing is billed during the trial, and charges can start only after you upgrade to a paid account yourself. When the trial ends (after 90 days, or sooner if its $300 credit is used up), Google switches the APIs off until you upgrade. Do step 4 before you upgrade.
3. Project picker at the top → **New project** → name it `WanderMe` → **Create**, then select it.
4. Menu ☰ → **Billing**: check that the project is linked to a billing account. The Maps APIs don't work without one.

### 2. Turn on the two APIs
With the WanderMe project selected, open each page and press **Enable**:
- Maps JavaScript API: <https://console.cloud.google.com/apis/library/maps-backend.googleapis.com>
- Places API (New): <https://console.cloud.google.com/apis/library/places.googleapis.com>

### 3. Create the key and lock it to your site
1. Open <https://console.cloud.google.com/apis/credentials> → **Create credentials** → **API key**. Copy the key (it starts with `AIza`). If Google's Maps welcome page already made a key for you, use that one and restrict it the same way.
2. Click the key's name to edit it.
3. **Application restrictions** → **Websites** → **Add** → `https://fedeplug.github.io/*` → **Done**.
4. **API restrictions** → **Restrict key** → tick **Maps JavaScript API** and **Places API (New)**.
5. **Save**. It can take a few minutes before the changes apply.

### 4. Daily limits: the guarantee
Once a daily limit is reached, Google refuses those requests for the rest of the day (until midnight Pacific time; WanderMe tells you when that is where you are). With these numbers a month can't go past the free amounts, whichever device uses the key: 32 a day × 31 days = 992, under the free 1,000.

1. Open <https://console.cloud.google.com/google/maps-apis/quotas> and choose **Places API (New)**.
2. For each line below, find its quota per day, tick it, click **Edit**, enter the limit and submit.

| Requests | Limit per day | Free per month |
|---|---|---|
| Text Search (searches) | 32 | 1,000 |
| Get Place (place details) | 32 | 1,000 |
| Place photos | 32 | 1,000 |
| Autocomplete (search box) | 300 | 10,000 |

The labels in the console may read a little differently. Get Place serves both search-box picks and saved-place refreshes, so its 32 a day is for both together. If Google won't let you edit a quota during the Free Trial, that's fine, since the trial can't charge you: set the limits before you upgrade.

Google's documentation lists no daily limit for map loads. If the console shows one for **Maps JavaScript API** (such as *Map loads per day*), set it to 300 (300 × 31 = 9,300, under the free 10,000). Either way WanderMe stops each device at its share of the free 10,000 (4,500 with two devices, about 145 app starts a day).

### 5. A budget alarm
Menu ☰ → **Billing** → **Budgets & alerts** → **Create budget**: the WanderMe project, amount 1 (in your billing currency), alerts at 50 %, 90 % and 100 %. A budget stops nothing; it only emails you, and Google's billing figures can be up to two days late. If that email ever comes, **Billing → Reports** shows what was used.

### 6. Paste the key into WanderMe
Open WanderMe, paste the key, and set **Devices that use this key** to the number of phones, computers and browsers where you'll paste it (2 for a phone and a laptop). ⚙ Settings shows how much of each free amount this device has used this month.

### Why you won't pay
- **Google's daily limits** (step 4) stop searches, place details, photos and search-box requests before a month's free amount can run out, from any device.
- **WanderMe's own limits** count every Google request on each device and stop at 90 % of each free amount, shared out between your devices. Google photos load only when you open a place, and once per visit.
- **Map loads**: WanderMe's own limit keeps each device far below the free 10,000, and so does Google's daily limit if your console offers one.
- **The key** works only from your GitHub Pages site and only for these two APIs.
- **The budget alarm** (step 5) emails you if anything is ever charged.

What could still cost money: Google lowering its free amounts (it changed them in March 2025, so look at the [price list](https://developers.google.com/maps/billing-and-pricing/pricing) now and then), or skipping step 4 and using the key on more devices than you entered.

### What WanderMe uses
| Action | Google requests |
|---|---|
| Explore search | 1 search per filter that's on (up to 4); each brings Google's 20 best matches for that filter |
| Inspire me | 4 searches |
| Opening a Google place | 1 photo |
| Opening a saved Google place | 1 place details and 1 photo |
| Picking a place in the search box | up to 12 search-box requests and 1 place details in the cheapest tier |
| Starting the app | 1 map load |

With the daily limit of 32 searches that makes 8 full searches a day. OpenStreetMap, Waymarked Trails and Wikipedia are free and never count.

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
docs/js/sources.js         data: Google Places, Waymarked Trails, Overpass, Wikipedia, ranking, Google's free amounts
docs/js/app.js             map, search, filters, bottom sheet, screens, favourites, install
docs/sw.js                 makes it installable; network first, so installed copies update
docs/manifest.webmanifest  app name, icons and id (keep "id": "./" so installed copies stay recognised)
docs/icons/                app icons
```

Settings and saved places are stored under names that start with `wander.`, from before the app was renamed WanderMe. Leave them, and the manifest id, as they are: changing them would make installed copies lose the key and saved places, or install a second time.

The free amounts WanderMe stays inside are in `GOOGLE_FREE` at the top of `docs/js/sources.js`. If Google changes its price list, change them there and the limits in step 4.

## Known limits
- Google's Text Search returns at most 20 places per search, so each filter shows Google's 20 best matches: in big areas the best-known places, not all of them.
- Google photos appear only when you open a place, because Google bills every photo it sends.
- The public OpenStreetMap servers are sometimes overloaded; the app tries several and tells you if it couldn't load them (Google results still show).
- Trails come from routes mapped on OpenStreetMap: excellent in Europe, good in popular Brazilian areas, patchy in remote regions.
