/* Sierra Leone Sky & Sea – 3-day history.
 * Reads history.json, which GitHub Actions updates every few minutes on the "data" branch.
 */
(function () {
  // Work out the data address from the site address (owner.github.io/repo/), with a fallback.
  const host = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : 'Jkabba';
  const repo = location.hostname.endsWith('.github.io') ? (location.pathname.split('/')[1] || 'sierraleone-tracker') : 'sierraleone-tracker';
  const DATA_URL = `https://raw.githubusercontent.com/${host}/${repo}/data/history.json`;
  const REFRESH_MS = 2 * 60 * 1000;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } }
  };

  let data = null;
  let kind = store.get('sl_hist_kind') === 'ships' ? 'ships' : 'planes';

  const time = (t) => new Date(t * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const dayKey = (t) => new Date(t * 1000).toDateString();
  const dayLabel = (t) => {
    const d = new Date(t * 1000), today = new Date();
    const y = new Date(); y.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  };
  const dur = (s) => {
    const m = Math.max(1, Math.round(s / 60));
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr ${m % 60} min`;
  };
  const ago = (t) => {
    const m = Math.round((Date.now() / 1000 - t) / 60);
    return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} hr ago`;
  };
  const placeTxt = (p) => p ? `${p.city || p.code}${p.code ? ' (' + p.code + ')' : ''}${p.country ? ', ' + p.country : ''}` : null;

  const stillHere = (v) => {
    const gap = kind === 'planes' ? (data.plane_gap || 2700) : (data.ship_gap || 21600);
    const last = data.status?.updated || v.last_seen;
    return last - v.last_seen < Math.min(gap, 20 * 60);
  };

  function category(v) {
    if (kind === 'planes') return v.category || 'Overflight';
    if (v.in_port) return 'Called at Freetown port';
    return 'Passed through';
  }

  // ---------- Filters ----------
  function buildFilters() {
    const items = data[kind] || [];
    const days = [...new Map(items.slice().sort((a, b) => b.first_seen - a.first_seen)
      .map((v) => [dayKey(v.first_seen), dayLabel(v.first_seen)])).entries()];
    const prevDay = $('day').value;
    $('day').innerHTML = '<option value="">All 3 days</option>' + days.map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('');
    if (days.some(([k]) => k === prevDay)) $('day').value = prevDay;

    const cats = kind === 'planes'
      ? ['Arrival – Freetown', 'Departure – Freetown', 'Freetown (route not known)', 'Overflight']
      : ['Called at Freetown port', 'Passed through'];
    const prevCat = $('cat').value;
    $('cat').innerHTML = '<option value="">All types</option>' + cats.map((c) => `<option>${esc(c)}</option>`).join('');
    if (cats.includes(prevCat)) $('cat').value = prevCat;
  }

  function filtered() {
    const q = $('q').value.trim().toLowerCase();
    const day = $('day').value, cat = $('cat').value;
    return (data[kind] || []).filter((v) => {
      if (day && dayKey(v.first_seen) !== day) return false;
      if (cat && category(v) !== cat) return false;
      if (!q) return true;
      return JSON.stringify(v).toLowerCase().includes(q);
    }).sort((a, b) => b.first_seen - a.first_seen);
  }

  // ---------- Rendering ----------
  function planeItem(v) {
    const from = placeTxt(v.origin), to = placeTxt(v.destination);
    const cat = category(v);
    const badge = v.emergency ? '<span class="badge sos">Emergency signal</span>'
      : `<span class="badge ${cat.startsWith('Overflight') ? '' : 'in'}">${esc(cat)}</span>`;
    return `<li>
      <div class="row1"><span>${esc(v.callsign || v.reg || v.hex.toUpperCase())}</span>${badge}</div>
      <div class="route">${from || to ? `${esc(from || 'Unknown')} → ${esc(to || 'Unknown')}` : '<span class="note">Route not known</span>'}</div>
      <div class="row2">${esc(v.operator || v.owner || 'Operator not known')} · ${esc(v.aircraft || v.type || 'Aircraft type not known')}${v.reg ? ' · ' + esc(v.reg) : ''}${v.reg_country ? ' (' + esc(v.reg_country) + ')' : ''}</div>
      <div class="row2 times">${timesTxt(v)}</div>
    </li>`;
  }

  function shipItem(v) {
    const cat = category(v);
    return `<li>
      <div class="row1"><span>${esc(v.name || 'MMSI ' + v.mmsi)}</span><span class="badge ${v.in_port ? 'in' : ''}">${esc(cat)}</span></div>
      <div class="route">${esc(v.type || 'Type not known')}${v.flag ? ' · Flag: ' + esc(v.flag) : ''}${v.length ? ' · ' + esc(v.length) + ' m long' : ''}</div>
      <div class="row2">${v.destination ? 'Declared destination: ' + esc(v.destination) : 'Destination not given'}${v.imo ? ' · IMO ' + esc(v.imo) : ''}</div>
      <div class="row2 times">${timesTxt(v)}</div>
    </li>`;
  }

  function timesTxt(v) {
    const inT = `${dayLabel(v.first_seen)}, ${time(v.first_seen)}`;
    if (stillHere(v)) return `🟢 Came in ${inT} · <b>still in the area</b>`;
    if (v.last_seen === v.first_seen) return `Seen once: ${inT} (passed through between checks)`;
    const out = dayKey(v.first_seen) === dayKey(v.last_seen) ? time(v.last_seen) : `${dayLabel(v.last_seen)}, ${time(v.last_seen)}`;
    return `Came in ${inT} · Left ${out} · about ${dur(v.last_seen - v.first_seen)}`;
  }

  function renderStats() {
    const p = data.planes || [], s = data.ships || [];
    const n = (arr, f) => arr.filter(f).length;
    const tiles = [
      [p.length, 'planes in 3 days'],
      [n(p, (v) => v.category === 'Arrival – Freetown'), 'arrived at Freetown'],
      [n(p, (v) => v.category === 'Departure – Freetown'), 'departed Freetown'],
      [n(p, (v) => v.category === 'Overflight'), 'flew over'],
      [data.status?.ships_enabled ? s.length : '—', 'ships in 3 days'],
      [data.status?.ships_enabled ? n(s, (v) => v.in_port) : '—', 'called at Freetown port']
    ];
    $('stats').innerHTML = tiles.map(([v, l]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  }

  function render() {
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.kind === kind));
    const items = filtered();
    if (kind === 'ships' && !data.status?.ships_enabled) {
      $('list').innerHTML = `<li class="empty">Ship history has not been switched on yet. It needs a free AISStream key –
        see the setup guide. Live ships can still be seen on the <a href="ships.html">Ships</a> page.</li>`;
      return;
    }
    $('list').innerHTML = items.length
      ? items.map(kind === 'planes' ? planeItem : shipItem).join('')
      : `<li class="empty">No ${kind} recorded for this selection yet.</li>`;
  }

  // ---------- CSV ----------
  function csv() {
    const iso = (t) => new Date(t * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
    const rows = kind === 'planes'
      ? [['Flight', 'Registration', 'Operator', 'Registered owner', 'Aircraft', 'From', 'To', 'Type of visit', 'First seen', 'Last seen', 'Still in area'],
        ...filtered().map((v) => [v.callsign, v.reg, v.operator, v.owner, v.aircraft || v.type, placeTxt(v.origin), placeTxt(v.destination), category(v), iso(v.first_seen), iso(v.last_seen), stillHere(v) ? 'Yes' : 'No'])]
      : [['Name', 'MMSI', 'IMO', 'Type', 'Flag', 'Length (m)', 'Declared destination', 'Type of visit', 'First seen', 'Last seen', 'Still in area'],
        ...filtered().map((v) => [v.name, v.mmsi, v.imo, v.type, v.flag, v.length, v.destination, category(v), iso(v.first_seen), iso(v.last_seen), stillHere(v) ? 'Yes' : 'No'])];
    const text = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' }));
    a.download = `sierra-leone-${kind}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- Load ----------
  async function load() {
    try {
      const r = await fetch(`${DATA_URL}?t=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store' });
      if (r.status === 404) throw new Error('not-yet');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      data = await r.json();
      const st = data.status || {};
      const stale = Date.now() / 1000 - (st.updated || 0) > 45 * 60;
      $('dot').className = 'dot ' + (stale ? 'err' : 'live');
      $('state').textContent = stale
        ? `Recorder last ran ${ago(st.updated)} – history may be out of date`
        : `Recorder last ran ${ago(st.updated)}${st.planes_ok ? '' : ' (plane data unavailable on last run)'}`;
      buildFilters(); renderStats(); render();
    } catch (e) {
      $('dot').className = 'dot err';
      $('state').textContent = e.message === 'not-yet'
        ? 'History is being set up – the first records appear within about 15 minutes.'
        : 'Could not load history – will retry shortly.';
      if (!data) $('list').innerHTML = '<li class="empty">No history to show yet.</li>';
    }
  }

  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    kind = b.dataset.kind; store.set('sl_hist_kind', kind);
    if (data) { buildFilters(); render(); }
  }));
  for (const id of ['day', 'cat']) $(id).addEventListener('change', render);
  $('q').addEventListener('input', render);
  $('csv').addEventListener('click', () => data && csv());

  load();
  setInterval(() => { if (!document.hidden) load(); }, REFRESH_MS);
})();
