/**
 * bb-beachsafe-logger
 *
 * Daily capture of the BeachSafe (SLSA / UNSW Bluebottle Watch) bluebottle forecast for
 * Manly into Supabase public.bb_beachsafe_log, to benchmark the app's BBF model offline.
 *
 * PRIVATE research logging. BeachSafe's terms forbid redistribution, so:
 *   - nothing here is ever shown in the app or on a public page;
 *   - the HTTP response below never contains a forecast value, only status, counts
 *     and field NAMES (the schema, for confirming the parser);
 *   - BeachSafe is fetched at most once a day per beach (see the gate below).
 *
 * The gate. One successful capture per beach per Sydney day, enforced against the table:
 *   - cron (06:00 AEDT): captures unless today's row already has http 200, so it also
 *     retries a failed manual capture.
 *   - opening the URL (GET /): captures only if there is NO row for today at all, so a
 *     stranger hitting the URL can at most bring the day's single fetch forward, and a
 *     second hit is refused without touching BeachSafe.
 *   - if the table cannot be read, nothing is fetched (fails closed).
 * Worst case: two BeachSafe fetches in a day (a failed manual one, then the cron retry).
 *
 * Secret (owner sets it; never in code):  SUPABASE_SERVICE_KEY  (service_role key)
 * No KV, no other bindings.
 */

const SUPABASE_URL = 'https://gkspukabnfbzrvjoewpc.supabase.co';
const TABLE = 'bb_beachsafe_log';
const API = 'https://beachsafe.nano.town';
const BEACHES = [{ id: 9184, name: 'Manly' }];   // add {id, name} to log more beaches

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(run(env, 'cron'));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.pathname !== '/') {
      return new Response('Not found', { status: 404 });
    }
    const result = await run(env, 'manual');
    return new Response(JSON.stringify(result, null, 2), {
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' }
    });
  }
};

/** Sydney calendar date, YYYY-MM-DD, matching the table's captured_day default. */
function sydneyDay(d = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(d);
}

async function run(env, mode) {
  const day = sydneyDay();
  const summary = { day, mode, beaches: [] };
  for (const b of BEACHES) {
    const existing = await todaysRow(env, b.id, day);
    if (existing.error) {
      summary.beaches.push({ beach: b.name, skipped: 'table unreadable, nothing fetched', detail: existing.error });
      continue;
    }
    if (mode === 'manual' && existing.row) {
      summary.beaches.push({ beach: b.name, skipped: 'already captured today', http: existing.row.http_status });
      continue;
    }
    if (mode === 'cron' && existing.row && existing.row.http_status === 200) {
      summary.beaches.push({ beach: b.name, skipped: 'already captured today', http: 200 });
      continue;
    }

    const res = await fetchBeach(b.id);
    const bb = extractBluebottle(res.json);
    const stored = await store(env, {
      beach_id: b.id, beach_name: b.name, http_status: res.status,
      captured_at: new Date().toISOString(), captured_day: day,
      covered: bb.covered, today_band: bb.todayBand, today_state: bb.todayState,
      predictions: bb.predictions, raw: bb.raw
    });
    // Status and schema only: no forecast values leave this Worker.
    summary.beaches.push({
      beach: b.name, http: res.status, stored,
      coveredIsBool: typeof bb.covered === 'boolean',
      n: Array.isArray(bb.predictions) ? bb.predictions.length : 0,
      todayBandFound: bb.todayBand != null,
      todayStateFound: bb.todayState != null,
      shape: shapeOf(res.json, bb)
    });
  }
  return summary;
}

async function todaysRow(env, beachId, day) {
  try {
    const r = await fetch(
      `${SUPABASE_URL}/rest/v1/${TABLE}?beach_id=eq.${beachId}&captured_day=eq.${day}&select=http_status`,
      { headers: sbHeaders(env) }
    );
    if (!r.ok) return { error: `supabase ${r.status}` };
    const rows = await r.json();
    return { row: Array.isArray(rows) && rows.length ? rows[0] : null };
  } catch (e) {
    return { error: 'supabase unreachable' };
  }
}

async function fetchBeach(id) {
  try {
    const r = await fetch(`${API}/api/v5/beach/${id}`, {
      headers: {
        'Accept': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        'Origin': 'https://beachsafe.org.au',
        'Referer': 'https://beachsafe.org.au/'
      }
    });
    let json = null;
    try { json = await r.json(); } catch (_) {}
    return { status: r.status, json };
  } catch (e) {
    return { status: 0, json: null };
  }
}

function extractBluebottle(j) {
  const empty = { covered: null, predictions: null, todayBand: null, todayState: null, raw: null, weatherAt: null };
  if (!j || typeof j !== 'object') return empty;
  const candidates = [
    ['beach.weather', j.beach && j.beach.weather],
    ['data.weather',  j.data && j.data.weather],
    ['weather',       j.weather]
  ];
  const hit = candidates.find(([, w]) => w && typeof w === 'object');
  const weatherAt = hit ? hit[0] : '(root)';
  const weather = hit ? hit[1] : j;
  const predictions =
    firstArray(weather, ['bluebottlePredictions', 'bluebottle_predictions']) ||
    firstArray(j,       ['bluebottlePredictions', 'bluebottle_predictions']) ||
    deepFindArray(j, /bluebottle/i, 0);
  const covered =
    firstBool(weather, ['bluebottleCovered', 'bluebottle_covered']) ??
    firstBool(j,       ['bluebottleCovered', 'bluebottle_covered']);
  const today = Array.isArray(predictions) && predictions.length ? predictions[0] : null;
  return {
    covered,
    predictions: predictions || null,
    todayBand:  today ? (pick(today, ['short']) ?? (today.band && today.band.short) ?? null) : null,
    todayState: today ? (pick(today, ['state']) ?? (today.band && today.band.state) ?? null) : null,
    raw: weather,
    weatherAt
  };
}

/** Field names and types only, for confirming the parser. Never values. */
function shapeOf(j, bb) {
  if (!j || typeof j !== 'object') return null;
  const typeMap = o => o && typeof o === 'object' && !Array.isArray(o)
    ? Object.fromEntries(Object.entries(o).map(([k, v]) =>
        [k, Array.isArray(v) ? `array(${v.length})` : v === null ? 'null' : typeof v]))
    : null;
  const predKeys = {};
  if (Array.isArray(bb.predictions)) {
    for (const p of bb.predictions) {
      const t = typeMap(p);
      if (t) Object.assign(predKeys, t);
      if (p && p.band && typeof p.band === 'object') {
        for (const [k, v] of Object.entries(typeMap(p.band))) predKeys['band.' + k] = v;
      }
    }
  }
  return {
    topKeys: Object.keys(j),
    weatherAt: bb.weatherAt,
    weatherKeys: bb.raw && typeof bb.raw === 'object' ? Object.keys(bb.raw) : null,
    predictionFields: predKeys
  };
}

function pick(o, keys)       { for (const k of keys) if (o && o[k] != null) return o[k]; return null; }
function firstArray(o, keys) { for (const k of keys) if (o && Array.isArray(o[k])) return o[k]; return null; }
function firstBool(o, keys)  { for (const k of keys) if (o && typeof o[k] === 'boolean') return o[k]; return null; }
function deepFindArray(o, re, depth) {
  if (!o || typeof o !== 'object' || depth > 6) return null;
  for (const [k, v] of Object.entries(o)) if (Array.isArray(v) && re.test(k)) return v;
  for (const v of Object.values(o)) if (v && typeof v === 'object') {
    const r = deepFindArray(v, re, depth + 1); if (r) return r;
  }
  return null;
}

function sbHeaders(env) {
  return {
    'apikey': env.SUPABASE_SERVICE_KEY,
    'Authorization': 'Bearer ' + env.SUPABASE_SERVICE_KEY
  };
}

async function store(env, row) {
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${TABLE}?on_conflict=beach_id,captured_day`, {
      method: 'POST',
      headers: {
        ...sbHeaders(env),
        'Content-Type': 'application/json',
        'Prefer': 'resolution=merge-duplicates,return=minimal'
      },
      body: JSON.stringify(row)
    });
    return r.status;
  } catch (e) {
    return 0;
  }
}
