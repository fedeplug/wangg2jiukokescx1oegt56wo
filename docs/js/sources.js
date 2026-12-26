/* Data layer: Google Places (ratings, photos, bars, attractions) + OpenStreetMap (trails, viewpoints, landmarks).
   Every result is normalised to:
   { id, source: 'google'|'osm', cat, name, lat, lng, rating, count, summary, address, url, photo, photoCredit, wiki, score } */
(function () {
  'use strict';

  const CATS = {
    hike:    { label: 'Hikes',          emoji: '🥾', gQuery: 'hiking trail',        gType: null },
    photo:   { label: 'Picture spots',  emoji: '📸', gQuery: 'tourist attraction',  gType: 'tourist_attraction' },
    bar:     { label: 'Bars',           emoji: '🍹', gQuery: 'bar',                 gType: 'bar' },
    history: { label: 'Landmarks',      emoji: '🏛️', gQuery: 'historical landmark', gType: 'historical_landmark' },
  };

  const G_FIELDS = ['id', 'displayName', 'location', 'rating', 'userRatingCount', 'types',
    'editorialSummary', 'photos', 'googleMapsURI', 'formattedAddress'];

  /* ---------- geometry ---------- */
  const R_EARTH = 6371;
  const rad = d => d * Math.PI / 180;
  function distKm(a, b) {
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R_EARTH * Math.asin(Math.sqrt(h));
  }
  function bbox(c, km) {
    const dLat = km / 111.32;
    const dLng = km / (111.32 * Math.max(Math.cos(rad(c.lat)), 0.05));
    return { south: Math.max(c.lat - dLat, -85), north: Math.min(c.lat + dLat, 85), west: c.lng - dLng, east: c.lng + dLng };
  }
  function tiles(c, km, n) {
    const b = bbox(c, km), out = [];
    const h = (b.north - b.south) / n, w = (b.east - b.west) / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      out.push({ south: b.south + i * h, north: b.south + (i + 1) * h, west: b.west + j * w, east: b.west + (j + 1) * w });
    }
    return out;
  }

  /* ---------- daily safety cap on Google searches ---------- */
  const today = () => new Date().toISOString().slice(0, 10);
  const Usage = {
    get() {
      const u = JSON.parse(localStorage.getItem('wander.usage') || '{}');
      return u.date === today() ? u : { date: today(), count: 0 };
    },
    cap() { return +localStorage.getItem('wander.cap') || 40; },
    take(n = 1) {
      const u = this.get();
      if (u.count + n > this.cap()) {
        const e = new Error(`Daily safety cap reached (${this.cap()} Google searches). Raise it in Settings or try tomorrow.`);
        e.cap = true; throw e;
      }
      u.count += n; localStorage.setItem('wander.usage', JSON.stringify(u));
    },
  };

  /* ---------- Google Places ---------- */
  let PlaceCls = null;
  const memCache = new Map(); // session-only cache (Google terms don't allow storing place content)

  async function places() {
    if (!PlaceCls) PlaceCls = (await google.maps.importLibrary('places')).Place;
    return PlaceCls;
  }

  function fromGoogle(p, cat) {
    const ph = p.photos && p.photos[0];
    return {
      id: 'g:' + p.id, gid: p.id, source: 'google', cat,
      name: p.displayName || 'Unnamed',
      lat: p.location.lat(), lng: p.location.lng(),
      rating: p.rating || null, count: p.userRatingCount || 0,
      summary: p.editorialSummary || '',
      address: p.formattedAddress || '',
      url: p.googleMapsURI || null,
      photo: ph ? ph.getURI({ maxWidth: 800 }) : null,
      thumb: ph ? ph.getURI({ maxWidth: 160 }) : null,
      photoCredit: ph && ph.authorAttributions && ph.authorAttributions[0]
        ? { name: ph.authorAttributions[0].displayName, uri: ph.authorAttributions[0].uri } : null,
      types: p.types || [],
    };
  }

  async function googleText(cat, query, rect, opts = {}) {
    const key = [cat, query, rect.south.toFixed(3), rect.west.toFixed(3), rect.north.toFixed(3), rect.east.toFixed(3)].join('|');
    if (memCache.has(key)) return memCache.get(key);
    Usage.take(1);
    const Place = await places();
    const req = { textQuery: query, fields: G_FIELDS, locationRestriction: rect, maxResultCount: 20, language: 'en' };
    if (opts.type) { req.includedType = opts.type; req.useStrictTypeFiltering = false; }
    let res;
    try {
      res = await Place.searchByText(req);
    } catch (err) {
      // Some type/region combos are rejected — retry once without the type filter.
      if (opts.type) { delete req.includedType; delete req.useStrictTypeFiltering; res = await Place.searchByText(req); }
      else throw err;
    }
    const out = (res.places || []).filter(p => p.location).map(p => fromGoogle(p, cat));
    memCache.set(key, out);
    return out;
  }

  async function placeById(gid, cat) {
    Usage.take(1);
    const Place = await places();
    const p = new Place({ id: gid });
    await p.fetchFields({ fields: G_FIELDS });
    return fromGoogle(p, cat);
  }

  /* ---------- OpenStreetMap (Overpass) ---------- */
  // Public Overpass servers are often busy: try several, each with a time limit.
  const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];

  function fetchTimeout(url, opts, ms) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    return fetch(url, { ...opts, signal: ctl.signal }).finally(() => clearTimeout(t));
  }

  function osmQuery(c, km, cats) {
    const a = `(around:${Math.round(km * 1000)},${c.lat.toFixed(5)},${c.lng.toFixed(5)})`;
    const parts = [];
    if (cats.includes('hike')) parts.push(
      `node["natural"="peak"]["name"]["wikipedia"]${a};`);
    if (cats.includes('photo')) parts.push(
      `node["tourism"="viewpoint"]["name"]${a};`,
      `node["natural"="waterfall"]["name"]${a};`);
    if (cats.includes('history')) parts.push(
      `nwr["historic"~"^(castle|fort|ruins|archaeological_site|monument|monastery|city_gate|manor|church|tower|aqueduct)$"]["name"]${a};`);
    if (!parts.length) return null;
    return `[out:json][timeout:45];(${parts.join('')});out center tags 400;`;
  }

  function osmCat(t) {
    if (t.route === 'hiking' || t.natural === 'peak') return 'hike';
    if (t.tourism === 'viewpoint' || t.natural === 'waterfall') return 'photo';
    if (t.historic) return 'history';
    return null;
  }

  function fromOsm(el) {
    const t = el.tags || {};
    const cat = osmCat(t);
    const lat = el.lat ?? (el.center && el.center.lat), lng = el.lon ?? (el.center && el.center.lon);
    if (!cat || lat == null) return null;
    const name = t['name:en'] || t.name;
    let extra = [];
    if (t.distance) extra.push(`${t.distance} km`);
    if (t.ele) extra.push(`${t.ele} m`);
    if (t.historic && t.historic !== 'yes') extra.push(t.historic.replace(/_/g, ' '));
    return {
      id: `o:${el.type}/${el.id}`, source: 'osm', cat, name, lat, lng,
      rating: null, count: 0,
      summary: t.description || extra.join(' · '),
      address: '', url: null,
      photo: /^https?:\/\//.test(t.image || '') ? t.image : null, thumb: null,
      wiki: t.wikipedia || null, wikidata: t.wikidata || null,
      osmUrl: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    };
  }

  async function osmSearch(c, km, cats) {
    const q = osmQuery(c, km, cats);
    if (!q) return [];
    let lastErr;
    for (const url of OVERPASS) {
      try {
        const r = await fetchTimeout(url, { method: 'POST', body: 'data=' + encodeURIComponent(q),
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 20000);
        if (!r.ok) throw new Error('Overpass ' + r.status);
        const j = JSON.parse(await r.text()); // a busy server answers 200 with an HTML error page → throws → next server
        return (j.elements || []).map(fromOsm).filter(Boolean);
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  }

  /* ---------- Hiking trails: Waymarked Trails (OpenStreetMap hiking routes, reliable API) ---------- */
  const WMT = 'https://hiking.waymarkedtrails.org/api/v1';
  const toMerc = (lat, lng) => [lng * 20037508.34 / 180, Math.log(Math.tan((90 + lat) * Math.PI / 360)) * 6378137];
  const fromMerc = (x, y) => ({ lng: x * 180 / 20037508.34, lat: (2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2) * 180 / Math.PI });

  async function trailSearch(c, km) {
    const b = bbox(c, km);
    const [x1, y1] = toMerc(b.south, b.west), [x2, y2] = toMerc(b.north, b.east);
    const r = await fetchTimeout(`${WMT}/list/by_area?bbox=${x1.toFixed(0)},${y1.toFixed(0)},${x2.toFixed(0)},${y2.toFixed(0)}&limit=100`, {}, 20000);
    if (!r.ok) throw new Error('Waymarked Trails ' + r.status);
    const seen = new Set();
    const list = (await r.json()).results.filter(t => {
      const n = norm(t.name);
      if (!t.name || seen.has(n) || /^acesso|^access|^zugang/i.test(t.name)) return false;
      seen.add(n); return true;
    });
    // International/national/regional routes first, then local ones; details (location, length) for the first 30.
    const rank = { INT: 0, NAT: 1, REG: 2, LOC: 3 };
    list.sort((a, b) => (rank[a.group] ?? 4) - (rank[b.group] ?? 4));
    const picked = list.slice(0, 30);
    const out = [];
    for (let i = 0; i < picked.length; i += 8) {
      const chunk = await Promise.all(picked.slice(i, i + 8).map(t =>
        fetchTimeout(`${WMT}/details/${t.type}/${t.id}`, {}, 15000).then(r => r.ok ? r.json() : null).catch(() => null)));
      chunk.forEach((d, k) => {
        if (!d || !d.bbox) return;
        const t = picked[i + k];
        const p = fromMerc((d.bbox[0] + d.bbox[2]) / 2, (d.bbox[1] + d.bbox[3]) / 2);
        const lenKm = d.route && d.route.length ? d.route.length / 1000 : null;
        const tags = d.tags || {};
        const wiki = tags.wikipedia || (d.wikipedia ? Object.entries(d.wikipedia).map(([l, v]) => `${l}:${v}`)[0] : null);
        out.push({
          id: `o:relation/${t.id}`, source: 'osm', cat: 'hike', name: t.name, lat: p.lat, lng: p.lng,
          rating: null, count: 0,
          summary: [lenKm ? `${lenKm < 10 ? lenKm.toFixed(1) : Math.round(lenKm)} km trail` : 'Trail', d.description && d.description !== t.name ? d.description : ''].filter(Boolean).join(' · '),
          address: '', url: null, photo: null, thumb: null,
          wiki, wikidata: tags.wikidata || null, group: t.group,
          osmUrl: `https://hiking.waymarkedtrails.org/#route?id=${t.id}`,
        });
      });
    }
    return out;
  }

  /* ---------- Wikipedia summaries (for OSM items) ---------- */
  async function wikiSummary(tag) {
    const m = /^([a-z\-]+):(.+)$/.exec(tag || '');
    if (!m) return null;
    try {
      const r = await fetch(`https://${m[1]}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(m[2].replace(/ /g, '_'))}`);
      if (!r.ok) return null;
      const j = await r.json();
      return { extract: j.extract, image: j.originalimage?.source || j.thumbnail?.source, url: j.content_urls?.mobile?.page };
    } catch { return null; }
  }

  /* ---------- ranking + merging ---------- */
  // "Rating × number of reviews": rating weighted by log of review count, so famous places win.
  function score(p) {
    if (p.source === 'google') return (p.rating || 0) * Math.log10((p.count || 0) + 1);
    const group = { INT: 4, NAT: 3, REG: 2, LOC: 1 }[p.group] || 0;
    return (p.wiki || p.wikidata ? 6 : 2) + (p.photo ? 1 : 0) + group + (p.group ? 3 : 0); // marked trails get a boost
  }
  const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

  function merge(lists, center, km) {
    const byId = new Map();
    for (const p of lists.flat()) {
      if (distKm(center, p) > km) continue;
      const prev = byId.get(p.id);
      if (!prev) byId.set(p.id, p);
    }
    const all = [...byId.values()];
    const google = all.filter(p => p.source === 'google');
    // Drop OSM items that duplicate a Google result (similar name, < 1.5 km apart).
    const out = all.filter(p => {
      if (p.source !== 'osm') return true;
      const n = norm(p.name);
      return !google.some(g => {
        const gn = norm(g.name);
        return distKm(g, p) < 1.5 && n.length > 3 && (gn.includes(n) || n.includes(gn));
      });
    });
    out.forEach(p => { p.score = score(p); p.dist = distKm(center, p); });
    return out.sort((a, b) => b.score - a.score);
  }

  // Google results sometimes miscategorise (e.g. a restaurant under "bar"); keep sensible types.
  const BAR_TYPES = ['bar', 'pub', 'night_club', 'wine_bar', 'cocktail_bar', 'sports_bar', 'beer_garden', 'lounge_bar', 'karaoke', 'brewery', 'live_music_venue', 'irish_pub', 'hookah_bar', 'brewpub'];
  function sane(p) {
    if (p.source !== 'google') return true;
    if (p.cat === 'bar') return p.types.some(t => BAR_TYPES.includes(t));
    return true;
  }

  /* ---------- public API ---------- */
  async function explore(center, km, cats, onProgress) {
    const n = km <= 30 ? 1 : 2;          // 1 or 4 tiles per category: keeps Google usage low
    const rects = tiles(center, km, n);
    const jobs = [];
    const errors = [];
    for (const cat of cats) {
      const def = CATS[cat];
      for (const r of rects) jobs.push(googleText(cat, def.gQuery, r, { type: def.gType }).catch(e => { errors.push(e); return []; }));
    }
    const osmCats = cats.filter(c => c !== 'bar');
    const osmJob = osmSearch(center, km, osmCats).catch(e => { errors.push(Object.assign(e, { osm: true })); return []; });
    const trailJob = cats.includes('hike')
      ? trailSearch(center, km).catch(e => { errors.push(Object.assign(e, { trails: true })); return []; }) : [];
    onProgress && onProgress(`Searching Google (${jobs.length} queries), OpenStreetMap and Waymarked Trails…`);
    const lists = await Promise.all([...jobs, osmJob, trailJob]);
    const cap = errors.find(e => e.cap);
    if (cap && lists.every(l => !l.length)) throw cap;
    return { places: merge(lists, center, km).filter(sane), errors };
  }

  async function inspire(center, onProgress) {
    const km = 500;
    const rects = [bbox(center, km), ...tiles(center, km, 2)]; // whole area + 4 quadrants per category
    const want = { hike: ['hiking trail', 'national park'], bar: ['famous bar'], photo: ['tourist attraction'] };
    const jobs = [], errors = [];
    for (const [cat, queries] of Object.entries(want)) {
      for (const q of queries) for (const r of (q === 'national park' ? [rects[0]] : rects)) {
        jobs.push(googleText(cat, q, r, { type: cat === 'photo' ? 'tourist_attraction' : cat === 'bar' ? 'bar' : null })
          .catch(e => { errors.push(e); return []; }));
      }
    }
    onProgress && onProgress(`Finding the most famous places within 500 km (${jobs.length} queries)…`);
    const lists = await Promise.all(jobs);
    const cap = errors.find(e => e.cap);
    if (cap && lists.every(l => !l.length)) throw cap;
    const all = merge(lists, center, km).filter(sane);
    const top = {};
    for (const cat of ['hike', 'bar', 'photo']) {
      top[cat] = all.filter(p => p.cat === cat && p.count >= 20).slice(0, 5);
    }
    // If Google knows fewer than 5 well-reviewed hikes, fill up with famous OSM trails (ones with a Wikipedia page first).
    if (top.hike.length < 5) {
      const trails = await trailSearch(center, 300).catch(() => []);
      const extra = merge([trails], center, km).filter(t => !top.hike.some(h => norm(h.name) === norm(t.name)));
      top.hike = top.hike.concat(extra.slice(0, 5 - top.hike.length));
    }
    return { top, errors };
  }

  window.Sources = { CATS, explore, inspire, placeById, wikiSummary, distKm, bbox, Usage,
    _test: { osmSearch, trailSearch, merge } }; // _test: lets the free sources be checked without a Google key
})();
