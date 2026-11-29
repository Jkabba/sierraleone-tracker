/* Sierra Leone Sky & Sea – live aircraft
 * Positions:  adsb.lol (fallback: airplanes.live) – free, no key.
 * Routes, airline, owner, photo: adsbdb.com – free, no key.
 */
(function () {
  const G = window.SL_GEO;
  const CFG = {
    query: { lat: 8.3, lon: -13.0, nm: 250 },   // circle covering Sierra Leone and its waters
    refreshMs: 10000,
    sources: [
      'https://api.adsb.lol/v2/point/{lat}/{lon}/{nm}',
      'https://api.airplanes.live/v2/point/{lat}/{lon}/{nm}'
    ],
    lookupGapMs: 350,
    cacheHours: 12
  };

  // ---------- Map ----------
  const map = L.map('map', { zoomControl: true }).setView(G.centre, 7);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 13,
    attribution: '&copy; OpenStreetMap contributors · Aircraft: adsb.lol, adsbdb'
  }).addTo(map);
  const ll = (p) => p.map(([lon, lat]) => [lat, lon]);
  L.polygon(ll(G.sea),  { color: '#0a5fb4', weight: 1, dashArray: '4 4', fillOpacity: 0.04 }).addTo(map)
    .bindTooltip('Sierra Leone sea area (approx. 200 nm)');
  L.polygon(ll(G.land), { color: '#1a7f4b', weight: 2, fillOpacity: 0.06 }).addTo(map)
    .bindTooltip('Sierra Leone');
  L.circleMarker(G.lungi, { radius: 5, color: '#1a7f4b', fillOpacity: 1 }).addTo(map)
    .bindTooltip('Freetown International Airport (Lungi) – FNA');

  // ---------- Helpers ----------
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } }
  };
  const fmtAlt = (a) => (a === 'ground' ? 'On the ground' : a == null ? '—' : `${Math.round(a).toLocaleString('en-GB')} ft`);
  const fmtSpd = (k) => (k == null ? '—' : `${Math.round(k)} knots (${Math.round(k * 1.852)} km/h)`);
  const airport = (a) => a ? `${a.municipality || a.name}${a.iata_code ? ' (' + a.iata_code + ')' : ''}${a.country_name ? ', ' + a.country_name : ''}` : null;
  const SQUAWK = { '7500': 'Hijack alert', '7600': 'Radio failure', '7700': 'Emergency' };

  // ---------- Details lookup (adsbdb) with cache ----------
  const details = new Map(Object.entries(store.get('sl_details') || {}));
  const now = () => Date.now();
  for (const [k, v] of details) if (!v || now() - v.t > CFG.cacheHours * 3600e3) details.delete(k);
  const pending = new Set();
  const queue = [];
  let pumping = false;

  async function getJSON(url) {
    const r = await fetch(url);
    if (!r.ok) return null;
    const j = await r.json();
    return j && typeof j.response === 'object' ? j.response : null;
  }
  async function lookup(hex, cs) {
    const base = 'https://api.adsbdb.com/v0/';
    let aircraft = null, route = null;
    const both = cs ? await getJSON(`${base}aircraft/${hex}?callsign=${encodeURIComponent(cs)}`) : null;
    if (both) { aircraft = both.aircraft || null; route = both.flightroute || null; }
    if (!aircraft) { const a = await getJSON(`${base}aircraft/${hex}`); aircraft = a && a.aircraft; }
    if (!route && cs) { const c = await getJSON(`${base}callsign/${encodeURIComponent(cs)}`); route = c && c.flightroute; }
    return { aircraft: aircraft || null, route: route || null, t: now() };
  }
  function want(hex, cs) {
    const key = `${hex}|${cs || ''}`;
    if (details.has(key) || pending.has(key)) return;
    pending.add(key); queue.push({ key, hex, cs }); pump();
  }
  async function pump() {
    if (pumping) return; pumping = true;
    while (queue.length) {
      const job = queue.shift();
      try { details.set(job.key, await lookup(job.hex, job.cs)); }
      catch { details.set(job.key, { aircraft: null, route: null, t: now() - (CFG.cacheHours - 0.25) * 3600e3 }); } // retry in ~15 min
      pending.delete(job.key);
      store.set('sl_details', Object.fromEntries(details));
      render();
      await sleep(CFG.lookupGapMs);
    }
    pumping = false;
  }
  const info = (p) => details.get(`${p.hex}|${p.cs || ''}`) || {};

  // ---------- Entry log (this device, 24 h) ----------
  let log = (store.get('sl_log') || []).filter((e) => now() - e.t < 24 * 3600e3);
  const inside = new Set();
  function noteEntry(p) {
    if (log.some((e) => e.hex === p.hex && now() - e.t < 3 * 3600e3)) return;
    log.unshift({ hex: p.hex, cs: p.cs, t: now() });
    log = log.slice(0, 200);
    store.set('sl_log', log);
  }

  // ---------- Live positions ----------
  let planes = [];
  const markers = new Map();
  let openHex = null;

  async function fetchPositions() {
    let err;
    for (const tpl of CFG.sources) {
      const url = tpl.replace('{lat}', CFG.query.lat).replace('{lon}', CFG.query.lon).replace('{nm}', CFG.query.nm);
      try {
        const r = await fetch(url, { cache: 'no-store' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        return { list: j.ac || j.aircraft || [], source: new URL(url).hostname };
      } catch (e) { err = e; }
    }
    throw err;
  }

  function icon(p) {
    const col = p.sos ? 'var(--danger)' : p.inArea ? 'var(--accent)' : 'var(--outside)';
    const size = p.ground ? 16 : 24;
    return L.divIcon({
      className: 'plane-icon', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
      html: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" style="transform:rotate(${p.track || 0}deg)">
        <path fill="${col}" stroke="#fff" stroke-width=".8" d="M12 2c.8 0 1.3.9 1.3 2v5.2l7.7 4.6v2l-7.7-2.3v4.6l2.2 1.7V21L12 20l-3.5 1v-1.2l2.2-1.7v-4.6L3 15.8v-2l7.7-4.6V4c0-1.1.5-2 1.3-2z"/></svg>`
    });
  }

  function popupHTML(p) {
    const d = info(p), a = d.aircraft || {}, r = d.route || {};
    const airline = r.airline?.name || p.ownOp || a.registered_owner || null;
    const from = airport(r.origin), to = airport(r.destination);
    const rows = [
      ['From', from || '<span class="note">Not known</span>'],
      ['To', to || '<span class="note">Not known</span>'],
      ['Operator', esc(airline || 'Not known')],
      a.registered_owner && a.registered_owner !== airline ? ['Registered owner', esc(a.registered_owner)] : null,
      ['Aircraft', esc([a.manufacturer, a.type].filter(Boolean).join(' ') || p.desc || p.type || 'Not known')],
      ['Registration', esc(p.reg || a.registration || '—') + (a.registered_owner_country_name ? ` · ${esc(a.registered_owner_country_name)}` : '')],
      ['Altitude', fmtAlt(p.alt)],
      ['Speed', fmtSpd(p.gs)],
      ['Heading', p.track != null ? `${Math.round(p.track)}°` : '—'],
      p.squawk ? ['Squawk', esc(p.squawk) + (p.sos ? ` – <b style="color:var(--danger)">${SQUAWK[p.squawk]}</b>` : '')] : null,
      ['Location', p.inArea ? '<b>Inside Sierra Leone area</b>' : 'Outside Sierra Leone area']
    ].filter(Boolean);
    const busy = pending.has(`${p.hex}|${p.cs || ''}`) ? '<div class="note">Looking up route and operator…</div>' : '';
    return `<div class="pop">
      <h3>${esc(p.cs || p.reg || p.hex.toUpperCase())}</h3>
      <div class="sub">${esc(airline || '')}</div>
      ${a.url_photo_thumbnail ? `<img src="${esc(a.url_photo_thumbnail)}" alt="Photo of ${esc(p.reg || 'aircraft')}" loading="lazy">` : ''}
      ${busy}
      <table>${rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}</table>
      <div class="links">
        <a href="https://globe.adsb.lol/?icao=${esc(p.hex)}" target="_blank" rel="noopener">Full track ↗</a>
        ${p.cs ? `<a href="https://www.flightaware.com/live/flight/${encodeURIComponent(p.cs)}" target="_blank" rel="noopener">Flight history ↗</a>` : ''}
      </div></div>`;
  }

  function openPlane(hex) {
    const m = markers.get(hex); if (!m) return;
    openHex = hex;
    map.setView(m.getLatLng(), Math.max(map.getZoom(), 8), { animate: false });
    m.openPopup();
  }

  function render() {
    const q = $('q').value.trim().toLowerCase();
    const onlyIn = $('onlyIn').checked;
    const shown = planes.filter((p) => {
      if (onlyIn && !p.inArea) return false;
      if (!q) return true;
      const d = info(p);
      return [p.cs, p.reg, p.hex, p.type, p.ownOp, d.route?.airline?.name, d.route?.origin?.municipality, d.route?.destination?.municipality, d.aircraft?.registered_owner]
        .some((v) => v && String(v).toLowerCase().includes(q));
    });

    // markers
    const keep = new Set(shown.map((p) => p.hex));
    for (const [hex, m] of markers) if (!keep.has(hex)) { map.removeLayer(m); markers.delete(hex); }
    for (const p of shown) {
      let m = markers.get(p.hex);
      if (!m) {
        m = L.marker([p.lat, p.lon], { icon: icon(p) }).addTo(map);
        m.bindPopup('', { maxWidth: 300, maxHeight: Math.max(200, Math.round($('map').clientHeight * 0.65)), autoPanPadding: [20, 20] });
        m.on('popupopen', () => { openHex = p.hex; });
        m.on('popupclose', () => { if (openHex === p.hex) openHex = null; });
        markers.set(p.hex, m);
      } else {
        m.setLatLng([p.lat, p.lon]); m.setIcon(icon(p));
      }
      m.getPopup().setContent(popupHTML(p));
      m.bindTooltip(p.cs || p.reg || p.hex, { direction: 'top', offset: [0, -10] });
    }

    // list
    shown.sort((a, b) => (b.sos - a.sos) || (b.inArea - a.inArea) || String(a.cs || 'zz').localeCompare(String(b.cs || 'zz')));
    $('list').innerHTML = shown.length ? shown.map((p) => {
      const d = info(p), r = d.route || {};
      const routeTxt = r.origin && r.destination
        ? `${esc(r.origin.iata_code || r.origin.icao_code)} → ${esc(r.destination.iata_code || r.destination.icao_code)} · ${esc(r.origin.municipality)} to ${esc(r.destination.municipality)}`
        : '<span class="note">Route not known</span>';
      return `<li data-hex="${esc(p.hex)}">
        <div class="row1"><span>${esc(p.cs || p.reg || p.hex.toUpperCase())}</span>
          ${p.sos ? `<span class="badge sos">${SQUAWK[p.squawk]}</span>` : p.inArea ? '<span class="badge in">In SL area</span>' : '<span class="badge">Nearby</span>'}</div>
        <div class="route">${routeTxt}</div>
        <div class="row2">${esc(r.airline?.name || p.ownOp || d.aircraft?.registered_owner || 'Operator not known')} · ${esc(p.type || '')} · ${fmtAlt(p.alt)}</div>
      </li>`;
    }).join('') : `<li class="empty">No aircraft ${onlyIn ? 'inside the Sierra Leone area' : 'being tracked nearby'} at the moment. Coverage in this region is limited – see About.</li>`;

    // log (only if the page has one)
    if ($('log')) $('log').innerHTML = log.length ? log.map((e) => {
      const d = details.get(`${e.hex}|${e.cs || ''}`) || {}, r = d.route || {};
      const t = new Date(e.t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      return `<li data-hex="${esc(e.hex)}"><div class="row1"><span>${esc(e.cs || e.hex.toUpperCase())}</span><span class="badge">${t}</span></div>
        <div class="row2">${r.origin ? esc(r.origin.municipality) + ' → ' + esc(r.destination?.municipality || '?') + ' · ' : ''}${esc(r.airline?.name || '')}</div></li>`;
    }).join('') : '<li class="empty">Nothing logged yet. Aircraft are added here when they enter the Sierra Leone area while this page is open.</li>';

    $('nIn').textContent = planes.filter((p) => p.inArea).length;
    $('nAll').textContent = planes.length;
  }

  async function tick() {
    try {
      const { list, source } = await fetchPositions();
      planes = list.filter((a) => a.lat != null && a.lon != null && (a.seen_pos ?? 0) < 60).map((a) => {
        const cs = (a.flight || '').trim() || null;
        const p = {
          hex: String(a.hex).toLowerCase().replace('~', ''), cs, reg: a.r || null, type: a.t || null, desc: a.desc || null,
          ownOp: a.ownOp || null, lat: a.lat, lon: a.lon, alt: a.alt_baro ?? a.alt_geom ?? null,
          gs: a.gs ?? null, track: a.track ?? a.true_heading ?? null, squawk: a.squawk || null
        };
        p.ground = p.alt === 'ground';
        p.sos = !!SQUAWK[p.squawk];
        p.inArea = G.inArea(p.lon, p.lat);
        return p;
      });
      const nowIn = new Set();
      for (const p of planes) {
        want(p.hex, p.cs);
        if (p.inArea) { nowIn.add(p.hex); if (!inside.has(p.hex)) noteEntry(p); }
      }
      inside.clear(); nowIn.forEach((h) => inside.add(h));
      $('dot').className = 'dot live';
      $('state').textContent = 'Live';
      $('updated').textContent = `Updated ${new Date().toLocaleTimeString('en-GB')} · via ${source}`;
      render();
      if (openHex && markers.get(openHex)) markers.get(openHex).openPopup();
    } catch (e) {
      $('dot').className = 'dot err';
      $('state').textContent = 'Connection problem – retrying';
    }
  }

  // ---------- Events ----------
  $('q').addEventListener('input', render);
  $('onlyIn').checked = store.get('sl_onlyIn') === true;
  $('onlyIn').addEventListener('change', () => { store.set('sl_onlyIn', $('onlyIn').checked); render(); });
  for (const id of ['list', 'log']) if ($(id)) $(id).addEventListener('click', (e) => {
    const li = e.target.closest('li[data-hex]');
    if (li) { openPlane(li.dataset.hex); if (innerWidth <= 800) $('map').scrollIntoView({ behavior: 'smooth' }); }
  });

  tick();
  setInterval(() => { if (!document.hidden) tick(); }, CFG.refreshMs);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
})();
