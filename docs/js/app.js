/* WanderMe – UI: map, search, filters, bottom sheet, Explore / Inspire me / Saved, place detail. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const { CATS, Budget } = window.Sources;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const state = {
    tab: 'explore',
    center: null,          // {lat, lng, label}
    radius: +(localStorage.getItem('wander.radius') || 20),
    cats: new Set(JSON.parse(localStorage.getItem('wander.cats') || '["hike","photo","bar","history"]')),
    results: { explore: null, inspire: null },
    markers: [],
  };
  let map, circle, centerMarker, AdvancedMarker;

  /* ---------------- favourites ---------------- */
  const Favs = {
    all() { return JSON.parse(localStorage.getItem('wander.favs') || '[]'); },
    has(id) { return this.all().some(f => f.id === id); },
    toggle(p) {
      let f = this.all();
      if (f.some(x => x.id === p.id)) f = f.filter(x => x.id !== p.id);
      else f.unshift({ id: p.id, gid: p.gid, source: p.source, cat: p.cat, name: p.name, lat: p.lat, lng: p.lng,
        wiki: p.wiki || null, osmUrl: p.osmUrl || null, summary: p.source === 'osm' ? p.summary : '' });
      localStorage.setItem('wander.favs', JSON.stringify(f));
      return f.some(x => x.id === p.id);
    },
  };

  /* ---------------- setup / key ---------------- */
  function showSetup(canCancel) {
    $('#setup').classList.remove('hidden');
    $('#key-input').value = localStorage.getItem('wander.key') || '';
    $('#devices-input').value = Budget.devices();
    $('#key-cancel').classList.toggle('hidden', !canCancel);
    renderUsage(canCancel);
    renderGuideLink();
    renderInstall();
  }
  // How much of its share of each free Google amount this device has used this month.
  function renderUsage(show) {
    $('#usage-box').classList.toggle('hidden', !show);
    if (show) $('#usage-list').innerHTML = Object.entries(Budget.kinds).map(([k, v]) =>
      `<li><span>${esc(v.label)}</span><span>${Budget.used(k).toLocaleString()} / ${Budget.limit(k).toLocaleString()}</span></li>`).join('');
  }
  // The guide is the README of the repository this page is published from (user.github.io/repository/).
  function renderGuideLink() {
    const user = /^([\w-]+)\.github\.io$/i.exec(location.hostname), repo = location.pathname.split('/')[1];
    $('#guide-line').classList.toggle('hidden', !(user && repo));
    if (user && repo) $('#guide-link').href = `https://github.com/${user[1]}/${repo}#google-setup`;
  }
  $('#key-save').onclick = () => {
    const key = $('#key-input').value.trim();
    if (!/^AIza[\w-]{20,}$/.test(key)) { toast('That does not look like a Google API key (it starts with "AIza").'); return; }
    const devices = Math.max(1, Math.min(20, Math.round(+$('#devices-input').value) || 2));
    const changed = key !== localStorage.getItem('wander.key');
    localStorage.setItem('wander.key', key);
    localStorage.setItem('wander.devices', devices);
    if (changed || !window.google) location.reload();
    else $('#setup').classList.add('hidden');
  };
  $('#key-cancel').onclick = () => $('#setup').classList.add('hidden');
  $('#settings-btn').onclick = () => showSetup(true);

  /* ---------------- install as an app (phone and computer) ---------------- */
  // Chrome and Edge make their offer through an event that comes once and early; this script is loaded before it.
  // The installed app shares storage with the browser it came from, so the key and saved places stay.
  const isApp = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let installOffer = null, installed = false;
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); installOffer = e; renderInstall(); });
  addEventListener('appinstalled', () => { installOffer = null; installed = true; renderInstall(); });
  const INSTALL_HELP = {
    android: 'Open this page in Chrome. In its menu ⋮ choose “Install and create shortcut”, then “Install”. A shortcut alone would only open the browser again.',
    ios: 'Open this page in Safari, tap Share, then “Add to Home Screen”.',
    computer: 'Open this page in Chrome. In its menu ⋮ choose “Cast, save, and share”, then “Install page as app”. In Edge: menu … → “Apps” → “Install this site as an app”.',
  };
  function renderInstall() {
    const box = $('#install-box'), text = $('#install-text'), btn = $('#install-btn');
    if (isApp() || location.protocol === 'file:') { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    const ua = navigator.userAgent;
    const kind = /iphone|ipad/i.test(ua) ? 'ios' : /android/i.test(ua) ? 'android' : 'computer';
    btn.classList.toggle('hidden', !installOffer || installed);
    if (installed) text.textContent = `WanderMe is installed. Open it from its icon${kind === 'computer' ? ' in the Start menu or on the desktop' : ' among your other apps'}. You can close this tab.`;
    else if (installOffer) text.textContent = 'WanderMe gets its own icon and opens in its own window, without the browser around it. Your key and saved places stay.';
    else text.textContent = INSTALL_HELP[kind] + ' Already installed? Then open it from its icon.';
  }
  $('#install-btn').onclick = async () => {
    const e = installOffer; installOffer = null;   // an offer can be used only once
    if (!e) return;
    try { await e.prompt(); await e.userChoice; } finally { renderInstall(); }
  };

  window.gm_authFailure = () => {
    toast('Google rejected the API key. Check the key, enabled APIs and website restriction.', 8000);
    showSetup(false);
  };

  function loadGoogle(key) {
    return new Promise((resolve, reject) => {
      window.__wanderInit = resolve;
      const s = document.createElement('script');
      s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&loading=async&libraries=places,marker&callback=__wanderInit`;
      s.async = true;
      s.onerror = () => reject(new Error('Could not load Google Maps (offline?)'));
      document.head.appendChild(s);
    });
  }

  /* ---------------- map ---------------- */
  async function initMap() {
    const { Map, Circle } = await google.maps.importLibrary('maps');
    const core = await google.maps.importLibrary('core');
    AdvancedMarker = (await google.maps.importLibrary('marker')).AdvancedMarkerElement;
    const last = JSON.parse(localStorage.getItem('wander.center') || 'null');
    const opts = {
      center: last || { lat: -14.2, lng: -51.9 }, zoom: last ? 9 : 4,
      mapId: 'DEMO_MAP_ID', disableDefaultUI: true, zoomControl: false,
      gestureHandling: 'greedy', clickableIcons: false,
    };
    if (core.ColorScheme) opts.colorScheme = core.ColorScheme.FOLLOW_SYSTEM;
    Budget.take('map');   // Google bills one map load each time the app starts: stops here once this device's share is used
    map = new Map($('#map'), opts);
    circle = new Circle({ map: null, strokeColor: '#1f7a5a', strokeOpacity: .8, strokeWeight: 2, fillColor: '#1f7a5a', fillOpacity: .08, clickable: false });

    // Long-press (touch) or right-click (desktop) drops a pin.
    let timer = null, downAt = null;
    const pick = latLng => setCenter({ lat: latLng.lat(), lng: latLng.lng(), label: 'Dropped pin' }, true);
    map.addListener('contextmenu', e => { clearTimeout(timer); pick(e.latLng); });
    map.addListener('mousedown', e => { downAt = e.latLng; clearTimeout(timer); timer = setTimeout(() => pick(downAt), 650); });
    ['mouseup', 'dragstart', 'drag', 'zoom_changed'].forEach(ev => map.addListener(ev, () => clearTimeout(timer)));

    if (last) setCenter(last, false);
    await initAutocomplete();
  }

  async function initAutocomplete() {
    const lib = await google.maps.importLibrary('places');
    const slot = $('#ac-slot');
    const PAUSED = 'Search box paused for this month on this device – long-press the map instead.';
    const pause = msg => { slot.innerHTML = `<p class="muted small search-off">${esc(msg)}</p>`; };
    if (!lib.PlaceAutocompleteElement) return pause('Place search unavailable – long-press the map.');
    if (!Budget.can('typing') || !Budget.can('pick')) return pause(PAUSED);
    const ac = new lib.PlaceAutocompleteElement();
    ac.setAttribute('placeholder', 'Search a city, park, region…');
    slot.appendChild(ac);
    // Google bills the search box's requests. Every keystroke is counted, which is more than Google sends.
    ac.addEventListener('input', () => { try { Budget.take('typing'); } catch { pause(PAUSED); } });
    const handle = async (place, label) => {
      try { Budget.take('pick'); } catch (e) { toast(e.message, 6000); return; }
      // Location and viewport only: that keeps the pick in Google's cheapest place-details tier (10,000 free a month).
      try { await place.fetchFields({ fields: ['location', 'viewport'] }); }
      catch { toast('Google didn’t answer (its daily limit may be used up). Long-press the map instead.', 6000); return; }
      if (!place.location) return;
      setCenter({ lat: place.location.lat(), lng: place.location.lng(), label: label || 'the chosen place' }, true);
    };
    ac.addEventListener('gmp-select', ev => {
      const pr = ev.placePrediction;
      if (pr) handle(pr.toPlace(), (pr.mainText && pr.mainText.text) || (pr.text && pr.text.text));
    });
    ac.addEventListener('gmp-placeselect', ev => ev.place && handle(ev.place)); // older API versions
  }

  function setCenter(c, fit) {
    state.center = c;
    localStorage.setItem('wander.center', JSON.stringify(c));
    if (map && !centerMarker) {
      const el = document.createElement('div'); el.className = 'center-pin';
      centerMarker = new AdvancedMarker({ map, content: el, zIndex: 999 });
    }
    if (centerMarker) centerMarker.position = { lat: c.lat, lng: c.lng };
    drawCircle(fit);
    const label = c.label === 'Dropped pin' ? 'here' : c.label;
    $('#search-btn').disabled = false;
    $('#search-btn').textContent = `Search within ${state.radius} km of ${label}`;
    $('#inspire-btn').disabled = false;
    $('#inspire-btn').textContent = `Inspire me around ${label}`;
  }

  // Without a map (offline, or this month's map loads used up) the lists still work; these functions then do nothing.
  function drawCircle(fit) {
    if (!map) return;
    if (!state.center || state.tab === 'saved') { circle.setMap(null); return; }
    const km = state.tab === 'inspire' ? 500 : state.radius;
    circle.setCenter(state.center); circle.setRadius(km * 1000); circle.setMap(map);
    if (fit) map.fitBounds(circle.getBounds(), { top: 200, bottom: 120, left: 20, right: 20 });
  }

  function clearMarkers() { state.markers.forEach(m => (m.map = null)); state.markers = []; }

  function addMarkers(list, ranked) {
    clearMarkers();
    if (!map) return;
    list.forEach((p, i) => {
      const el = document.createElement('div');
      el.className = `pin ${p.cat}${ranked ? ' top' : ''}`;
      el.innerHTML = `<span>${ranked ? (i % 5) + 1 : CATS[p.cat].emoji}</span>`;
      const m = new AdvancedMarker({ map, position: { lat: p.lat, lng: p.lng }, content: el, title: p.name, gmpClickable: true });
      m.addListener('gmp-click', () => openDetail(p));
      state.markers.push(m);
    });
  }

  /* ---------------- controls ---------------- */
  const radius = $('#radius');
  radius.value = state.radius; $('#radius-out').textContent = state.radius + ' km';
  radius.oninput = () => {
    state.radius = +radius.value;
    $('#radius-out').textContent = state.radius + ' km';
    localStorage.setItem('wander.radius', state.radius);
    if (state.center) { drawCircle(false); setCenter(state.center, false); }
  };
  radius.onchange = () => state.center && drawCircle(true);

  $$('.chip').forEach(ch => {
    ch.classList.toggle('on', state.cats.has(ch.dataset.cat));
    ch.onclick = () => {
      const c = ch.dataset.cat;
      state.cats.has(c) ? state.cats.delete(c) : state.cats.add(c);
      ch.classList.toggle('on', state.cats.has(c));
      localStorage.setItem('wander.cats', JSON.stringify([...state.cats]));
      if (state.results.explore) {
        renderExplore(); // filter existing results instantly
        if (state.cats.has(c) && !state.fetchedCats?.has(c)) toast(`Tap Search again to include ${CATS[c].label.toLowerCase()}.`);
      }
    };
  });

  $$('.tab').forEach(t => (t.onclick = () => switchTab(t.dataset.tab)));
  function switchTab(tab) {
    state.tab = tab;
    $$('.tab').forEach(t => t.classList.toggle('on', t.dataset.tab === tab));
    $('#explore-controls').classList.toggle('hidden', tab !== 'explore');
    $('#inspire-controls').classList.toggle('hidden', tab !== 'inspire');
    drawCircle(!!state.center && tab !== 'saved');
    if (tab === 'explore') renderExplore();
    else if (tab === 'inspire') renderInspire();
    else renderSaved();
  }

  /* ---------------- searching ---------------- */
  function status(msg, isError) {
    const s = $('#status');
    if (!msg) { s.classList.add('hidden'); return; }
    s.textContent = msg; s.classList.remove('hidden'); s.classList.toggle('error', !!isError);
  }

  $('#search-btn').onclick = async () => {
    if (!state.center) return;
    const cats = [...state.cats];
    if (!cats.length) { toast('Turn on at least one filter.'); return; }
    const btn = $('#search-btn'); btn.disabled = true;
    $('#list').innerHTML = ''; setSheet('half');
    try {
      // Only the switched-on filters are searched (saves Google quota); turning a chip off later filters instantly.
      const r = await window.Sources.explore(state.center, state.radius, cats, m => status(m));
      state.results.explore = r.places;
      state.fetchedCats = new Set(cats);
      status(warnText(r.errors));
      renderExplore(true);
    } catch (e) { status(e.message || String(e), true); }
    btn.disabled = false;
  };

  $('#inspire-btn').onclick = async () => {
    if (!state.center) return;
    const btn = $('#inspire-btn'); btn.disabled = true;
    $('#list').innerHTML = ''; setSheet('half');
    try {
      const r = await window.Sources.inspire(state.center, m => status(m));
      state.results.inspire = r.top;
      status(warnText(r.errors));
      renderInspire(true);
    } catch (e) { status(e.message || String(e), true); }
    btn.disabled = false;
  };

  function warnText(errors) {
    if (!errors.length) return '';
    errors.forEach(e => console.warn(e));
    const limit = errors.find(e => e.cap || e.quota);
    if (limit) return `${limit.message} Free sources (trails, viewpoints, landmarks) still work.`;
    const osm = errors.find(e => e.osm), trails = errors.find(e => e.trails);
    const g = errors.find(e => !e.osm && !e.trails);
    if (g && (osm || trails)) return 'Some sources failed to answer – results may be incomplete.';
    if (g) return 'Some Google searches failed – results may be incomplete.';
    if (osm && trails) return 'OpenStreetMap didn’t answer this time (it gets busy) – Google results shown. Try again for more trails & viewpoints.';
    if (osm) return 'OpenStreetMap viewpoints/landmarks didn’t load this time (servers busy) – try again later.';
    return 'The trail database didn’t answer this time – try again for more trails.';
  }

  /* ---------------- rendering ---------------- */
  function itemHTML(p, rank) {
    const fav = Favs.has(p.id);
    // Lists show only free photos (OpenStreetMap). Google bills every photo, so its photos load only when a place is opened.
    const thumb = p.source === 'osm' && p.photo ? `style="background-image:url('${esc(p.photo)}')"` : '';
    const meta = [];
    if (p.rating) meta.push(`<span><span class="star">★</span> ${p.rating.toFixed(1)} (${p.count.toLocaleString()})</span>`);
    else if (p.source === 'osm') meta.push('<span>OpenStreetMap</span>');
    if (p.dist != null) meta.push(`<span>${p.dist < 10 ? p.dist.toFixed(1) : Math.round(p.dist)} km</span>`);
    if (p.source === 'osm' && p.summary) meta.push(`<span>${esc(p.summary)}</span>`);
    return `<div class="item" data-id="${esc(p.id)}">
      ${rank ? `<span class="rank">${rank}</span>` : ''}
      <div class="thumb" ${thumb}>${thumb ? '' : CATS[p.cat].emoji}</div>
      <div class="item-main"><div class="item-name">${esc(p.name)}</div><div class="item-meta">${meta.join('')}</div></div>
      <button class="fav-btn ${fav ? 'on' : ''}" aria-label="Save">${fav ? '★' : '☆'}</button>
    </div>`;
  }

  function bindList(list) {
    const byId = new Map(list.map(p => [p.id, p]));
    $$('#list .item').forEach(el => {
      const p = byId.get(el.dataset.id);
      el.onclick = e => {
        if (e.target.closest('.fav-btn')) {
          const on = Favs.toggle(p);
          const b = e.target.closest('.fav-btn'); b.classList.toggle('on', on); b.textContent = on ? '★' : '☆';
          toast(on ? 'Saved' : 'Removed from saved');
          if (state.tab === 'saved') renderSaved();
          return;
        }
        openDetail(p);
      };
    });
  }

  function renderExplore(fit) {
    $('#sheet-title').textContent = 'Explore';
    const all = state.results.explore;
    if (!all) {
      $('#sheet-count').textContent = '';
      $('#list').innerHTML = '<div class="empty">Search a place (or long-press the map), set a radius, then tap <b>Search</b>.</div>';
      clearMarkers(); return;
    }
    const shown = all.filter(p => state.cats.has(p.cat));
    $('#sheet-count').textContent = `${shown.length} places`;
    let html = '';
    for (const cat of Object.keys(CATS)) {
      if (!state.cats.has(cat)) continue;
      const items = shown.filter(p => p.cat === cat);
      if (!items.length) continue;
      html += `<h3 class="group-title"><span class="dot ${cat}"></span>${CATS[cat].label} <span class="muted small">${items.length}</span></h3>`;
      html += items.slice(0, 40).map(p => itemHTML(p)).join('');
    }
    $('#list').innerHTML = html || '<div class="empty">Nothing found for these filters. Try a bigger radius.</div>';
    bindList(shown);
    addMarkers(shown, false);
    if (fit && shown.length) fitTo(shown);
  }

  function renderInspire(fit) {
    $('#sheet-title').textContent = 'Inspire me';
    const top = state.results.inspire;
    if (!top) {
      $('#sheet-count').textContent = '';
      $('#list').innerHTML = '<div class="empty">Pick a place, then tap <b>Inspire me</b> for the 5 most famous hikes, bars and picture spots within 500 km.</div>';
      clearMarkers(); return;
    }
    const order = ['hike', 'photo', 'bar'];
    const flat = order.flatMap(c => top[c] || []);
    $('#sheet-count').textContent = `${flat.length} picks`;
    $('#list').innerHTML = order.map(cat => {
      const items = top[cat] || [];
      return `<h3 class="group-title"><span class="dot ${cat}"></span>Top ${CATS[cat].label.toLowerCase()}</h3>` +
        (items.length ? items.map((p, i) => itemHTML(p, i + 1)).join('') : '<div class="empty">No well-reviewed places found.</div>');
    }).join('');
    bindList(flat);
    clearMarkers();
    // Number markers 1–5 per category.
    if (map) order.forEach(cat => (top[cat] || []).forEach((p, i) => {
      const el = document.createElement('div');
      el.className = `pin ${cat} top`; el.innerHTML = `<span>${i + 1}</span>`;
      const m = new AdvancedMarker({ map, position: { lat: p.lat, lng: p.lng }, content: el, title: p.name, gmpClickable: true });
      m.addListener('gmp-click', () => openDetail(p));
      state.markers.push(m);
    }));
    if (fit && flat.length) fitTo(flat);
  }

  function renderSaved() {
    $('#sheet-title').textContent = 'Saved';
    const favs = Favs.all();
    if (state.center) favs.forEach(f => (f.dist = window.Sources.distKm(state.center, f)));
    $('#sheet-count').textContent = `${favs.length} saved`;
    $('#list').innerHTML = favs.length ? favs.map(p => itemHTML(p)).join('')
      : '<div class="empty">Tap ☆ on any place to build your trip list. Saved places stay on this device.</div>';
    bindList(favs);
    addMarkers(favs, false);
    if (favs.length) fitTo(favs);
    setSheet(favs.length ? 'half' : 'peek');
  }

  function fitTo(list) {
    if (!map) return;
    const b = new google.maps.LatLngBounds();
    list.forEach(p => b.extend({ lat: p.lat, lng: p.lng }));
    if (state.center && state.tab !== 'saved') b.extend(state.center);
    map.fitBounds(b, { top: 200, bottom: window.innerHeight * 0.5, left: 30, right: 30 });
  }

  /* ---------------- place detail ---------------- */
  async function openDetail(p) {
    $('#detail').classList.remove('hidden');
    renderDetail(p);
    // Saved Google places only store the ID → refresh details live.
    if (p.source === 'google' && !p.url && p.gid) {
      try { const fresh = await window.Sources.placeById(p.gid, p.cat); Object.assign(p, fresh); renderDetail(p); }
      catch (e) { toast(e.message); }
    }
    if (p.source === 'osm' && p.wiki && !p._wiki) {
      p._wiki = await window.Sources.wikiSummary(p.wiki) || {};
      if (!$('#detail').classList.contains('hidden')) renderDetail(p);
    }
  }

  function renderDetail(p) {
    const w = p._wiki || {};
    const gimg = p.source === 'google' ? window.Sources.googlePhoto(p) : null;   // counted against this device's share
    const gShown = !!gimg && !gimg.dataset.failed;
    const freeImg = p.source === 'osm' ? (p.photo || w.image) : null;
    const desc = p.source === 'google' ? p.summary : (w.extract || p.summary);
    const gmaps = p.url || (p.gid
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name)}&query_place_id=${p.gid}`
      : `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`);
    const dir = `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}` + (p.gid ? `&destination_place_id=${p.gid}` : '');
    const fav = Favs.has(p.id);
    const credit = gShown && p.photoCredit ? `Photo: <a href="${esc(p.photoCredit.uri)}" target="_blank" rel="noopener">${esc(p.photoCredit.name)}</a> · ` : '';
    const src = p.source === 'google' ? `${credit}Data © Google` :
      `Data © <a href="${esc(p.osmUrl)}" target="_blank" rel="noopener">OpenStreetMap contributors</a>` +
      (w.url ? ` · <a href="${esc(w.url)}" target="_blank" rel="noopener">Wikipedia</a>` : '');
    const noPhoto = p.source === 'google' && p.photo && !gimg
      ? '<p class="hint">No photo: this device has used its share of Google’s free photos for this month.</p>' : '';
    $('#detail-body').innerHTML = `
      <div class="hero" ${freeImg ? `style="background-image:url('${esc(freeImg)}')"` : ''}>${freeImg || gShown ? '' : CATS[p.cat].emoji}</div>
      <div class="detail-inner">
        <span class="tag ${p.cat}">${CATS[p.cat].label}</span>
        <h3>${esc(p.name)}</h3>
        <div class="item-meta">
          ${p.rating ? `<span><span class="star">★</span> ${p.rating.toFixed(1)} · ${p.count.toLocaleString()} reviews</span>` : ''}
          ${p.dist != null ? `<span>${Math.round(p.dist * 10) / 10} km away</span>` : ''}
        </div>
        ${desc ? `<p>${esc(desc)}</p>` : '<p class="muted">No description available.</p>'}
        ${p.address ? `<p class="muted small">${esc(p.address)}</p>` : ''}
        <div class="actions">
          <a class="btn primary" href="${esc(gmaps)}" target="_blank" rel="noopener">Open in Google Maps</a>
          <a class="btn ghost" href="${esc(dir)}" target="_blank" rel="noopener">Directions</a>
        </div>
        <div class="actions"><button class="btn ghost" id="detail-fav">${fav ? '★ Saved' : '☆ Save to favourites'}</button></div>
        ${noPhoto}
        <p class="src">${src}</p>
      </div>`;
    if (gShown) {
      const hero = $('#detail-body .hero');
      gimg.onerror = () => { gimg.dataset.failed = '1'; gimg.remove(); hero.textContent = CATS[p.cat].emoji; };
      hero.appendChild(gimg);   // the same picture each time: moving it doesn't load it again
    }
    $('#detail-fav').onclick = () => {
      const on = Favs.toggle(p);
      $('#detail-fav').textContent = on ? '★ Saved' : '☆ Save to favourites';
      if (state.tab === 'saved') renderSaved(); else refreshFavIcons();
    };
  }
  function refreshFavIcons() {
    $$('#list .item').forEach(el => {
      const on = Favs.has(el.dataset.id), b = el.querySelector('.fav-btn');
      b.classList.toggle('on', on); b.textContent = on ? '★' : '☆';
    });
  }
  $('#detail-close').onclick = () => $('#detail').classList.add('hidden');
  $('#detail').onclick = e => { if (e.target.id === 'detail') $('#detail').classList.add('hidden'); };

  /* ---------------- bottom sheet ---------------- */
  const sheet = $('#sheet');
  const STATES = ['peek', 'half', 'full'];
  function setSheet(s) { sheet.dataset.state = s; }
  (function sheetDrag() {
    let startY = 0, startT = 0, dragging = false, moved = false;
    const offsetFor = s => {
      const h = sheet.offsetHeight;
      return s === 'full' ? 0 : s === 'half' ? h * 0.45 : h - 92;
    };
    const down = e => { dragging = true; moved = false; startY = e.clientY; startT = offsetFor(sheet.dataset.state); sheet.classList.add('dragging'); e.target.setPointerCapture?.(e.pointerId); };
    const move = e => {
      if (!dragging) return;
      const dy = e.clientY - startY; if (Math.abs(dy) > 4) moved = true;
      const t = Math.max(0, Math.min(sheet.offsetHeight - 92, startT + dy));
      sheet.style.transform = `translateY(${t}px)`;
    };
    const up = e => {
      if (!dragging) return; dragging = false; sheet.classList.remove('dragging'); sheet.style.transform = '';
      if (!moved) { const i = STATES.indexOf(sheet.dataset.state); setSheet(STATES[(i + 1) % 3]); return; }
      const t = startT + (e.clientY - startY);
      setSheet(STATES.reduce((best, s) => Math.abs(offsetFor(s) - t) < Math.abs(offsetFor(best) - t) ? s : best, 'peek'));
    };
    ['#sheet-handle', '.sheet-head'].forEach(sel => $(sel).addEventListener('pointerdown', down));
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  })();

  /* ---------------- toast ---------------- */
  let toastT;
  function toast(msg, ms = 2500) {
    const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), ms);
  }

  /* ---------------- boot ---------------- */
  async function boot() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
    const key = localStorage.getItem('wander.key');
    if (!key) { showSetup(false); return; }
    $('#app').classList.remove('hidden');
    renderExplore();
    try { await loadGoogle(key); await initMap(); }
    catch (e) { status(e.message || String(e), true); setSheet('half'); }
  }
  boot();
})();
