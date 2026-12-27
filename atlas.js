// The Atlas: the map, its layers, the reports on it, and the drawer.
// The whole map is one style object built from the settings, so a change of theme, layer or report is one setStyle() call.
(function () {
  'use strict';
  const { h, icon, s: S } = AG;
  const R = AG.reports, C = AG.cases;
  const OVERLAYS = {
    Archive: [{ id: 'reports', name: 'Reports' }, { id: 'cases', name: 'Known cases' }],
    'Ordinary causes': [
      { id: 'power', name: 'Power lines', color: '#D9A21B', overpass: ['way["power"="line"]'] },
      { id: 'telecom', name: 'Radio masts', color: '#D2609A', overpass: ['node["man_made"~"^(mast|communications_tower)$"]', 'node["man_made"="tower"]["tower:type"="communication"]'] },
      { id: 'rail', name: 'Railways', color: '#C98652' },
      { id: 'water', name: 'Rivers', color: '#4E9BD1' },
    ],
    Map: [{ id: 'toggle-labels', name: 'Place names' }, { id: 'pois', name: 'Landmarks' }],
  };
  const CASE_ZOOM = 16;     // cases still together closer than this share one spot, so they open as a list
  const LIVE = Object.values(OVERLAYS).flat().filter((l) => l.overpass);
  const EMPTY = { type: 'FeatureCollection', features: [] };
  const INK = {
    dark: { land: '#1B1A19', water: '#0C0E10', park: '#1E201C', road: '#35322F', line: '#6A645D', text: '#CFC9C0', halo: '#141312', surface: '#221F1D', ink: '#E8E4DC' },
    light: { land: '#F0EDE7', water: '#C6D0D6', park: '#E4E7DA', road: '#D8D2C8', line: '#9A948A', text: '#3A3733', halo: '#F7F5F1', surface: '#FDFCFA', ink: '#1C1B19' },
    night: { land: '#000000', water: '#170404', park: '#000000', road: '#2C0C0B', line: '#5E1F1C', text: '#C8413F', halo: '#000000', surface: '#000000', ink: '#E5484D' },
  };
  // The same three shapes as the lists use, so a level reads without its color.
  const LEVEL_INK = ['', '#3F8FD0', '#E08A1E', '#D3342B'], NIGHT_INK = ['', '#8A2C29', '#B03A35', '#E5484D'];
  const SHAPE = ['', 'M20 9a11 11 0 1 0 .01 0z', 'M20 6 34 20 20 34 6 20z', 'M20 6 35 32H5z'];

  // What the checks of a known case came to: a square, where a report is a circle, diamond or triangle. Same shapes as icons cs-1 to cs-5.
  const CASE_INK = ['', '#7A5BC4', '#1F8A7D', '#77716A', '#96692B', '#4F7D3A'], CASE_NIGHT = ['', '#E5484D', '#C8413F', '#8A2C29', '#8A2C29', '#6E2320'];
  const GLYPH = ['', 'M12 8a4 4 0 1 0 .01 0z', 'M12 6v12M12 8h4v8h-4M14 8v8', 'M9.3 9.6a2.8 2.8 0 1 1 4 2.6c-.9.5-1.3 1-1.3 1.9M12 16.8v.2', 'M8 8.5h8M8 12h8M8 15.5h5', 'M7.8 12.3l2.9 2.9 5.6-6.2'];

  let map = null, mapFailed = false, spot = null, cut = null;     // cut: reports sent after this time are hidden
  const live = {};                                                                   // the data and state of each Overpass layer
  LIVE.forEach((l) => { live[l.id] = { data: EMPTY, state: '', box: null, seq: 0 }; });

  const shown = () => (R.list || []).filter((r) => cut == null || (r.time != null && r.time <= cut));
  const point = (lng, lat, properties) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties });
  const casePoints = () => features(C.shown().filter((c) => c.lat != null).map((c) => point(c.lng, c.lat, { id: c.id, found: c.found.n })));
  /** A ring [km] around a point, for a case whose place is known, or shown, only roughly. */
  const ring = (p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [Array.from({ length: 65 }, (_, i) => { const a = i / 32 * Math.PI, d = p.km / 111.32; return [p.lng + d * Math.cos(a) / Math.cos(p.lat * Math.PI / 180), p.lat + d * Math.sin(a)]; })] } });
  const features = (list) => ({ type: 'FeatureCollection', features: list });

  /** The map style. [plain] leaves out everything but the ground, for the small map on the Send page. */
  AG.mapStyle = function (plain) {
    const c = INK[AG.theme()], on = S.layers, sat = S.base === 'satellite', L = [], T = 'transportation', lv = AG.theme() === 'night' ? NIGHT_INK : LEVEL_INK;
    const put = (id, type, from, paint, more) => L.push(Object.assign({ id, type, paint }, from ? { source: 'om', 'source-layer': from } : null, more));
    const text = sat ? '#FFFFFF' : c.text, halo = sat ? '#000000' : c.halo;
    const words = { 'text-color': text, 'text-halo-color': halo, 'text-halo-width': 1.4 };
    const name = ['coalesce', ['get', 'name:en'], ['get', 'name']];
    const sources = { om: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } };
    put('ground', 'background', null, { 'background-color': c.land });
    if (sat) {
      sources.sat = { type: 'raster', tileSize: 256, maxzoom: 18, tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'], attribution: 'Imagery: Esri, Maxar, Earthstar Geographics' };
      L.push({ id: 'sat', type: 'raster', source: 'sat' });
    } else {
      put('park', 'fill', 'park', { 'fill-color': c.park });
      put('water', 'fill', 'water', { 'fill-color': c.water });
      put('paths', 'line', T, { 'line-color': c.road, 'line-width': 1, 'line-dasharray': [2, 2] }, { minzoom: 13, filter: ['in', 'class', 'path', 'track'] });
      put('streets', 'line', T, { 'line-color': c.road, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 11, 0.6, 18, 8] }, { minzoom: 11, filter: ['in', 'class', 'minor', 'service', 'tertiary'] });
      put('roads', 'line', T, { 'line-color': c.road, 'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 5, 0.7, 18, 16] }, { filter: ['in', 'class', 'motorway', 'trunk', 'primary', 'secondary'] });
      put('buildings', 'fill', 'building', { 'fill-color': c.road, 'fill-opacity': 0.5 }, { minzoom: 14 });
    }
    put('borders', 'line', 'boundary', { 'line-color': sat ? '#FFFFFF' : c.line, 'line-width': ['match', ['get', 'admin_level'], 2, 1.2, 0.6], 'line-opacity': 0.8 }, { filter: ['all', ['<=', 'admin_level', 4], ['!=', 'maritime', 1]] });
    if (!plain && on.water) put('ov-water', 'line', 'waterway', { 'line-color': '#4E9BD1', 'line-width': ['interpolate', ['linear'], ['zoom'], 4, 1, 14, 3.5] });
    if (!plain && on.rail) put('ov-rail', 'line', T, { 'line-color': '#C98652', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1, 14, 2.5] }, { filter: ['==', 'class', 'rail'] });
    if (!plain) for (const l of LIVE) if (on[l.id]) {
      sources[l.id] = { type: 'geojson', data: live[l.id].data, attribution: '<a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' };
      L.push(l.id === 'power' ? { id: 'ov-power', type: 'line', source: l.id, paint: { 'line-color': l.color, 'line-width': 2 } }
        : { id: 'ov-' + l.id, type: 'circle', source: l.id, paint: { 'circle-color': l.color, 'circle-radius': 5, 'circle-stroke-width': 1.5, 'circle-stroke-color': c.surface } });
    }
    if (plain || on['toggle-labels']) {
      const label = (id, from, classes, size, min, max) => put(id, 'symbol', from, words, { minzoom: min, maxzoom: max, filter: ['in', 'class', ...classes], layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': size, 'text-max-width': 8 } });
      label('states', 'place', ['state'], 13, 4, 8);
      label('villages', 'place', ['village', 'suburb', 'hamlet'], 13, 11, 24);
      label('towns', 'place', ['town'], 13, 8, 24);
      label('cities', 'place', ['city'], ['interpolate', ['linear'], ['zoom'], 4, 13, 10, 17], 4, 24);
      label('countries', 'place', ['country'], 14, 1, 6);
    }
    if (!plain && on.pois) put('ov-pois', 'symbol', 'poi', words, { minzoom: 12, layout: { 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 13, 'text-max-width': 9 } });
    if (!plain) {
      sources.places = { type: 'geojson', data: features(S.places.map((p) => point(p.lng, p.lat, { name: p.name }))) };
      L.push({ id: 'places', type: 'circle', source: 'places', paint: { 'circle-radius': 6, 'circle-color': c.surface, 'circle-stroke-width': 3, 'circle-stroke-color': c.ink } });
      L.push({ id: 'places-name', type: 'symbol', source: 'places', layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'], 'text-size': 13, 'text-offset': [0, 1], 'text-anchor': 'top' }, paint: words });
      if (spot && spot.km) {
        sources.area = { type: 'geojson', data: ring(spot) };
        L.push({ id: 'area', type: 'fill', source: 'area', paint: { 'fill-color': text, 'fill-opacity': 0.12 } }, { id: 'area-edge', type: 'line', source: 'area', paint: { 'line-color': text, 'line-width': 1.5, 'line-dasharray': [3, 2] } });
      }
      if (on.cases && C.list) {
        sources.cases = { type: 'geojson', cluster: true, clusterMaxZoom: CASE_ZOOM, clusterRadius: 40, data: casePoints() };
        L.push({ id: 'case-clusters', type: 'circle', source: 'cases', filter: ['has', 'point_count'], paint: { 'circle-color': c.surface, 'circle-radius': ['step', ['get', 'point_count'], 15, 25, 19, 100, 24], 'circle-stroke-width': 1.5, 'circle-stroke-color': c.ink } });
        L.push({ id: 'case-count', type: 'symbol', source: 'cases', filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Regular'], 'text-size': 14, 'text-allow-overlap': true }, paint: { 'text-color': c.ink } });
        L.push({ id: 'case', type: 'symbol', source: 'cases', filter: ['!', ['has', 'point_count']], layout: { 'icon-image': ['concat', AG.theme() === 'night' ? 'casenight-' : 'case-', ['get', 'found']], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
      }
      sources.spot = { type: 'geojson', data: features(spot && !spot.km ? [point(spot.lng, spot.lat, {})] : []) };
      L.push({ id: 'spot', type: 'circle', source: 'spot', paint: { 'circle-radius': 7, 'circle-color': c.ink, 'circle-stroke-width': 3, 'circle-stroke-color': c.surface } });
      if (on.reports) {
        sources.reports = { type: 'geojson', cluster: true, clusterMaxZoom: 13, clusterRadius: 44, clusterProperties: { top: ['max', ['get', 'level']] }, data: features(shown().map((r) => point(r.lng, r.lat, { id: r.id, level: r.level.n }))) };
        L.push({ id: 'clusters', type: 'circle', source: 'reports', filter: ['has', 'point_count'], paint: { 'circle-color': c.surface, 'circle-radius': ['step', ['get', 'point_count'], 17, 25, 21, 100, 26], 'circle-stroke-width': 4, 'circle-stroke-color': ['match', ['get', 'top'], 3, lv[3], 2, lv[2], lv[1]] } });
        L.push({ id: 'cluster-count', type: 'symbol', source: 'reports', filter: ['has', 'point_count'], layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Bold'], 'text-size': 14, 'text-allow-overlap': true }, paint: { 'text-color': c.ink } });
        L.push({ id: 'report', type: 'symbol', source: 'reports', filter: ['!', ['has', 'point_count']], layout: { 'icon-image': ['concat', AG.theme() === 'night' ? 'night-' : 'level-', ['get', 'level']], 'icon-allow-overlap': true, 'icon-ignore-placement': true } });
      }
    }
    return { version: 8, name: AG.theme() + ' ' + S.base, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', sources, layers: L };
  };
  function caseImage(n, night) {
    const c = Object.assign(document.createElement('canvas'), { width: 40, height: 40 }), g = c.getContext('2d');
    const box = (d, color) => { g.fillStyle = color; g.beginPath(); g.moveTo(d + 8, d); g.arcTo(40 - d, d, 40 - d, 40 - d, 7); g.arcTo(40 - d, 40 - d, d, 40 - d, 7); g.arcTo(d, 40 - d, d, d, 7); g.arcTo(d, d, 40 - d, d, 7); g.fill(); };
    box(3, '#141414'); box(5, night ? '#000000' : '#FFFFFF'); box(7, (night ? CASE_NIGHT : CASE_INK)[n]);
    g.translate(2, 2); g.scale(1.5, 1.5);
    g.lineWidth = 2; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = night ? '#000000' : '#FFFFFF'; g.stroke(new Path2D(GLYPH[n]));
    return g.getImageData(0, 0, 40, 40);
  }
  function levelImage(n, night) {
    const c = Object.assign(document.createElement('canvas'), { width: 40, height: 40 }), g = c.getContext('2d'), p = new Path2D(SHAPE[n]);
    g.lineJoin = 'round';
    g.lineWidth = 8; g.strokeStyle = '#141414'; g.stroke(p);
    g.lineWidth = 4; g.strokeStyle = night ? '#000000' : '#FFFFFF'; g.stroke(p);
    g.fillStyle = (night ? NIGHT_INK : LEVEL_INK)[n]; g.fill(p);
    return g.getImageData(0, 0, 40, 40);
  }

  AG.mapCenter = () => { if (!map) return { lng: -98, lat: 39, zoom: 3 }; const c = map.getCenter().wrap(); return { lng: c.lng, lat: c.lat, zoom: map.getZoom() }; };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let goal = null;     // where to look once the map exists
  /** [aside]: a drawer is open, and on a phone it covers the lower part of the map, so the spot goes above it. */
  AG.lookAt = function (p, zoom, aside) {
    if (!map) { goal = [p, zoom, aside]; return; }
    const to = { center: [p.lng, p.lat], zoom: zoom || Math.max(map.getZoom(), 11) };
    map.easeTo(Object.assign(to, { duration: reduced.matches ? 0 : 600, offset: [0, aside && innerWidth <= 800 ? -mapBox.clientHeight * .32 : 0] }));
  };
  const restyle = () => { if (map) map.setStyle(AG.mapStyle()); };

  // ---- layers that come live from OpenStreetMap ----
  // Overpass is a shared free service: asked only close in, only for a view it has not sent yet, and only once the map rests.
  let timer;
  function fetchLive() {
    clearTimeout(timer);
    timer = setTimeout(() => { LIVE.forEach(fetchOne); note(); }, 600);
  }
  async function fetchOne(l) {
    const o = live[l.id];
    if (!S.layers[l.id] || !map || cur() !== 'atlas') return;
    if (map.getZoom() < 10) { o.state = 'Zoom in to see ' + l.name.toLowerCase() + '.'; return; }
    const b = map.getBounds(), w = b.getWest(), s = b.getSouth(), e = b.getEast(), n = b.getNorth();
    if (o.box && w >= o.box[0] && s >= o.box[1] && e <= o.box[2] && n <= o.box[3]) { if (!/^Loading/.test(o.state)) o.state = ''; return; }
    const mine = ++o.seq, px = (e - w) / 4, py = (n - s) / 4, box = [w - px, s - py, e + px, n + py];
    o.state = 'Loading ' + l.name.toLowerCase() + '.';
    const area = '(' + [box[1], box[0], box[3], box[2]].map((v) => v.toFixed(5)).join(',') + ');';
    try {
      const got = await AG.json('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: '[out:json][timeout:20];(' + l.overpass.map((q) => q + area).join('') + ');out geom;' }) });
      if (mine !== o.seq) return;
      // A query that ran out of time still answers 200, with a remark in place of the rest.
      if (got.remark) throw new Error(got.remark);
      o.data = features(got.elements.map((x) => (x.type === 'node' ? point(x.lon, x.lat, {}) : x.geometry ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: x.geometry.map((p) => [p.lon, p.lat]) } } : null)).filter(Boolean));
      o.box = box;
      o.state = '';
      restyle();
    } catch (x) {
      if (mine !== o.seq) return;
      console.error(l.name + ':', x);
      o.state = "Couldn't load " + l.name.toLowerCase() + '. Move the map to try again.';
    }
    note();
  }

  // ---- the page ----
  let drawer, dock, notes, layersBtn, casesBtn, browser = null, mapBox, cur = () => null;
  const note = () => { if (notes) AG.fill(notes, S.layers.cases && C.failed ? h('p', "Couldn't load the known cases. ", h('button.link', { onclick: () => C.load(true) }, 'Try again')) : null, LIVE.filter((l) => S.layers[l.id] && live[l.id].state).map((l) => h('p', live[l.id].state))); };
  function setSpot(p) {
    if (!p && !spot) return;
    spot = p;
    restyle();
  }
  function closeDrawer() {
    const was = drawer.contains(document.activeElement), layers = !!drawer.querySelector('#layer-tree-container'), listed = !!browser;
    drawer.hidden = true;
    browser = null;
    layersBtn.setAttribute('aria-expanded', 'false');
    setSpot(null);
    casesBtn.setAttribute('aria-expanded', 'false');
    if (was) (listed ? casesBtn : layers ? layersBtn : map ? map.getCanvas() : layersBtn).focus({ preventScroll: true });
  }
  function openDrawer(title, ...body) {
    browser = null;
    casesBtn.setAttribute('aria-expanded', 'false');
    AG.fill(drawer, h('div.dialog-head', h('h2', title), h('button.icon-btn', { 'aria-label': 'Close', onclick: closeDrawer }, icon('close'))), h('div.dialog-body', body));
    drawer.hidden = false;
    drawer.setAttribute('aria-label', title);
    layersBtn.setAttribute('aria-expanded', 'false');
    drawer.querySelector('button').focus({ preventScroll: true });
  }
  function openLayers() {
    if (!drawer.hidden && drawer.querySelector('#layer-tree-container')) return closeDrawer();
    setSpot(null);
    const choice = (type, name, value, text, checked, color, change) => h('label.choice', h('input', { type, name, value, checked, onchange: (e) => change(e.target) }), color ? h('i', { style: 'background:' + color }) : null, text);
    openDrawer('Layers', h('div', { id: 'layer-tree-container' },
      h('h3', 'Base'), h('div.choices', [['map', 'Map'], ['satellite', 'Satellite']].map(([v, t]) => choice('radio', 'basemap', v, t, S.base === v, null, () => AG.save({ base: v })))),
      Object.entries(OVERLAYS).map(([group, list]) => [h('h3', group, group === 'Ordinary causes' ? AG.info('Ordinary causes', 'Power lines, radio masts, trains and moving water can explain a reading or a sound. Turn these on to see what is near a report.', 'Power lines and masts come live from OpenStreetMap once you zoom in. Not everything is mapped, so an empty area is not proof that nothing is there.') : null),
        h('div.choices', list.filter((l) => l.id !== 'cases' || C.list).map((l) => choice('checkbox', 'overlay', l.id, l.name, S.layers[l.id], l.color, (n) => { AG.save({ layers: Object.assign({}, S.layers, { [l.id]: n.checked }) }); })))])));
    layersBtn.setAttribute('aria-expanded', 'true');
  }
  function openReport(r) {
    setSpot(null);
    openDrawer(r.title, AG.reportBody(r, null, closeDrawer));
  }
  function openCase(c, back) {
    setSpot(c.lat == null ? null : { lat: c.lat, lng: c.lng, km: c.km });
    openDrawer(c.title, C.body(c, back));
  }
  const near = () => { const c = map.getCenter(), s = C.start; return Math.hypot((c.lng - s.lng) * Math.cos(s.lat * Math.PI / 180), c.lat - s.lat) < 1.5 && map.getZoom() > 6; };
  function openCases() {
    if (browser) return closeDrawer();
    setSpot(null);
    if (!S.layers.cases) AG.save({ layers: Object.assign({}, S.layers, { cases: true }) });
    const list = C.browser({
      changed: () => { const s = map && map.getSource('cases'); if (s) s.setData(casePoints()); drawDock(); },
      inView: (c) => !map || map.getBounds().contains([c.lng, c.lat]),
      away: () => map && !near(), go: () => AG.lookAt(C.start, C.start.zoom),
      open: (c) => { if (c.lat != null) AG.lookAt(c, Math.max(map ? map.getZoom() : 0, c.km ? Math.min(11, 13 - Math.log2(c.km)) : 13), true); openCase(c, openCases); },
    });
    openDrawer('Known cases', list.node);
    browser = list;
    casesBtn.setAttribute('aria-expanded', 'true');
  }
  function openSpot(p) {
    setSpot(p);
    const name = h('input.field', { id: 'place-name', maxlength: 60, required: true, placeholder: 'Old mill', autocomplete: 'off' });
    openDrawer('This spot', h('p.num', AG.coords(p.lat, p.lng)),
      h('div.actions', h('a.btn', { href: '#send?lat=' + p.lat.toFixed(6) + '&lng=' + p.lng.toFixed(6) }, icon('add'), 'Report here')),
      h('form.form', { onsubmit: (e) => { e.preventDefault(); if (!name.value.trim()) return; AG.keepPlace({ name: name.value.trim(), lat: p.lat, lng: p.lng }); closeDrawer(); } },
        h('div.pair', h('label', { for: 'place-name' }, 'Name this place to save it'), h('div.join', name, h('button.btn.plain', { type: 'submit' }, 'Save')))));
  }
  const PRESS = ['clusters', 'report', 'case-clusters', 'case'];
  function press(e) {
    const pad = 6, box = [[e.point.x - pad, e.point.y - pad], [e.point.x + pad, e.point.y + pad]];
    const hits = map.queryRenderedFeatures(box, { layers: PRESS.filter((id) => map.getLayer(id)) });
    const cluster = hits.find((f) => f.properties.cluster);
    if (cluster) {
      const src = map.getSource(cluster.source);
      src.getClusterExpansionZoom(cluster.properties.cluster_id, (err, z) => {
        if (err) return;
        if (cluster.source !== 'cases' || z <= CASE_ZOOM) return AG.lookAt({ lng: cluster.geometry.coordinates[0], lat: cluster.geometry.coordinates[1] }, z + 0.2);
        src.getClusterLeaves(cluster.properties.cluster_id, 500, 0, (bad, leaves) => { if (!bad) openSome(new Set(leaves.map((f) => f.properties.id))); });
      });
      return;
    }
    const ids = new Set(hits.map((f) => f.properties.id)), found = (R.list || []).filter((r) => ids.has(r.id));
    if (found.length === 1) openReport(found[0]);
    else if (found.length) { setSpot(null); openDrawer(AG.count(found.length, 'report') + ' here', h('div.rows', found.map((r) => h('button.row', { onclick: () => openReport(r) }, AG.plate(r.level), h('span.row-text', h('b', r.title), h('span.dim', r.time ? AG.date(r.time) : 'Date unknown')))))); }
    else if (hits.length) openSome(ids);
    else { const p = e.lngLat.wrap(); openSpot({ lat: p.lat, lng: p.lng }); }
  }

  function openSome(ids) {
    const found = C.shown().filter((c) => ids.has(c.id)), again = () => openSome(ids);
    if (found.length === 1) return openCase(found[0]);
    setSpot(null);
    openDrawer(AG.count(found.length, 'case') + ' here', C.rows(found, (c) => openCase(c, again)));
  }

  function drawDock() {
    const list = shown(), all = R.list || [], times = all.map((r) => r.time).filter(Boolean), lo = Math.min(...times), hi = Math.max(...times);
    const state = h('p.dim', { role: 'status' }, R.state(), R.failed ? h('button.link', { onclick: () => R.load(true) }, 'Try again') : null);
    const kids = [h('div.key', AG.LEVELS.map((l) => h('span', icon('lv' + l.n, 'c' + l.n), l.name, R.list ? h('b.num', String(list.filter((r) => r.level === l).length)) : null)))];
    if (S.layers.cases && C.list) {
      const some = C.shown();
      kids.push(h('div.key.key-cases', C.FOUND.map((f) => h('span', icon('cs-' + f.n, 'cs' + f.n), f.name, h('b.num', String(some.filter((c) => c.found === f).length))))));
    }
    if (times.length && hi - lo > 86400000) {
      const when = h('b.num'), say = () => { when.textContent = cut == null ? 'All dates' : 'To ' + AG.date(cut); };
      const n = h('input', { type: 'range', id: 'time-range', min: 0, max: 200, 'aria-label': 'Show reports sent up to this date' });
      n.value = cut == null ? 200 : Math.round((cut - lo) / (hi - lo) * 200);
      n.addEventListener('input', () => {
        cut = +n.value >= 200 ? null : lo + (hi - lo) * n.value / 200;
        say();
        n.setAttribute('aria-valuetext', when.textContent);
        const now = shown();
        [...dock.querySelectorAll('.key:not(.key-cases) b')].forEach((b, i) => { b.textContent = now.filter((r) => r.level.n === i + 1).length; });
        const src = map && map.getSource('reports');
        if (src) src.setData(features(now.map((r) => point(r.lng, r.lat, { id: r.id, level: r.level.n }))));
      });
      say();
      kids.push(h('div.time', n, when));
    }
    if (!dock.contains(document.activeElement) || !dock.querySelector('#time-range')) AG.fill(dock, kids, state);
    else dock.lastElementChild.replaceWith(state);     // someone is moving the slider
  }

  function build(root) {
    layersBtn = h('button.bar-btn', { id: 'toggle-layers-btn', 'aria-expanded': 'false', onclick: openLayers }, icon('layers'), 'Layers');
    casesBtn = h('button.bar-btn', { id: 'cases-btn', 'aria-expanded': 'false', hidden: true, onclick: openCases }, icon('book'), 'Cases');
    const where = h('span.num', { id: 'coord-display' });
    drawer = h('aside.drawer', { hidden: true, onkeydown: (e) => { if (e.key === 'Escape') closeDrawer(); } });
    dock = h('div.panel.dock');
    notes = h('div.notes', { role: 'status' });
    mapBox = h('div', { id: 'map-container' });
    AG.fill(root, mapBox,
      h('div.map-top', h('div.panel.bar', layersBtn, casesBtn, h('a.bar-btn', { href: '#send', onclick: (e) => { if (!map) return; const c = AG.mapCenter(); e.preventDefault(); location.hash = '#send' + (c.zoom > 8 ? '?lat=' + c.lat.toFixed(6) + '&lng=' + c.lng.toFixed(6) : ''); } }, icon('add'), 'Report')), notes),
      h('div.map-side', h('button.icon-btn', { id: 'zoom-in', 'aria-label': 'Zoom in', title: 'Zoom in', onclick: () => map && map.zoomIn() }, icon('add')), h('button.icon-btn', { id: 'zoom-out', 'aria-label': 'Zoom out', title: 'Zoom out', onclick: () => map && map.zoomOut() }, icon('minus')),
        h('button.icon-btn', { id: 'locate-btn', 'aria-label': 'Go to my location', title: 'Go to my location', onclick: () => AG.locate().then((p) => AG.lookAt(p, 12), (e) => AG.toast(e.message)) }, icon('locate'))),
      h('div.map-foot', dock, h('div.panel.where', where)), drawer);
    try {
      map = new maplibregl.Map({ container: mapBox, style: AG.mapStyle(), center: [-98, 39], zoom: innerWidth < 800 ? 2.4 : 3.4, attributionControl: false });
    } catch (e) {
      console.error('Map:', e);
      mapFailed = true;
      AG.fill(mapBox, h('div.empty', h('b', "This browser couldn't draw the map"), h('p', 'It needs WebGL, which may be turned off. The reports are also in a list.'), h('a.btn', { href: '#reports' }, 'Open Reports')));
      return;
    }
    window.app.map = map;
    // The markers are drawn when the style first asks for them, and again after a full restyle drops them.
    map.on('styleimagemissing', (e) => { const m = /^(level|night|case|casenight)-([1-5])$/.exec(e.id); if (m && !map.hasImage(e.id)) map.addImage(e.id, (m[1].startsWith('case') ? caseImage : levelImage)(+m[2], m[1].endsWith('night')), { pixelRatio: 1.6 }); });
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ maxWidth: 90, unit: S.scale }), 'bottom-right');
    map.on('click', press);
    const read = (p) => { p = p.wrap(); where.textContent = AG.coords(p.lat, p.lng); };
    map.on('mousemove', (e) => {
      read(e.lngLat);
      const on = PRESS.filter((id) => map.getLayer(id));
      map.getCanvas().style.cursor = on.length && map.queryRenderedFeatures(e.point, { layers: on }).length ? 'pointer' : '';
    });
    map.on('move', () => read(map.getCenter()));     // with a finger there is no pointer to follow, so it reads the middle
    map.on('moveend', () => { fetchLive(); if (browser) browser.draw(); });
    let told = false;
    map.on('error', (e) => { console.error('Map:', e.error); if (!told && e.sourceId === 'om') { told = true; AG.toast("Part of the map didn't load. Check your connection."); } });
    read(map.getCenter());
    if (goal) { AG.lookAt(...goal); goal = null; }
    C.on(() => { casesBtn.hidden = !C.list; note(); restyle(); if (cur() === 'atlas') drawDock(); });
    R.on(() => { restyle(); if (cur() === 'atlas') drawDock(); });
    AG.onChange((p) => {
      if (p.scale) map._controls.filter((c) => c instanceof maplibregl.ScaleControl).forEach((c) => c.setUnit(p.scale));
      if ('theme' in p || 'layers' in p || 'base' in p || 'places' in p) restyle();
      if (p.layers) { fetchLive(); note(); drawDock(); }
      if ('bar' in p) map.resize();
    });
  }

  AG.views.atlas = function (root, query, current) {
    cur = current;
    if (!drawer) build(root);
    if (mapFailed) dock.hidden = true;
    if (map) map.resize();
    R.load();
    C.load().then(() => {
      if (cur() !== 'atlas' || !C.list) return;
      const c = C.list.find((x) => x.id === query.get('case'));
      if (c) { if (c.lat != null) AG.lookAt(c, c.km ? 9 : 13, true); openCase(c, openCases); } else if (query.has('case')) AG.toast('That case is not in the list.');
    });
    drawDock();
    fetchLive();
    const id = query.get('report');
    if (id) {
      const show = () => {
        const r = (R.list || []).find((x) => x.id === id);
        if (r) { cut = null; restyle(); drawDock(); AG.lookAt(r, 14); openReport(r); } else if (R.list) AG.toast('That report is no longer here.');
      };
      if (R.list) show(); else R.load().then(show);
    }
    return () => { if (!drawer.hidden) closeDrawer(); };
  };
})();
