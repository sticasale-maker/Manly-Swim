// Checks that the Oracle's own paragraph never argues with the dials beside it.
//
// Why: on 30 Dec 2026 a sweep found it saying "no significant surge" under a Drifty dial,
// "getting in isn't the issue" on a Caution entry, "today" in a paragraph about tomorrow,
// and a chop blamed on a wind that was not blowing yet.
//
// Writes the local paragraph for every mix of Entry, Chop and Surge, in every wording, for
// a morning, an afternoon and an evening, and reads what it says. No network.
//
//   node tests/oracle-words/run.cjs [path/to/index.html]
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const file = path.resolve(process.argv[2] || path.join(__dirname, '../../index.html'));
const URL_ = 'https://app.viz.net.au/Manly-Swim/';

const SWELLS = [[0.2, 90], [1, 90], [1, 170], [2.5, 60], [2.5, 175]];   // metres, degrees
const WEATHER = {
  fine:  { temp: 22, feelsLike: 22, cloud: 10, rainProb: 5, wxCode: 0 },
  storm: { temp: 22, feelsLike: 22, cloud: 50, rainProb: 5, wxCode: 1, stormAt: 11 },
};

function write({ hour, swells, weather, warning }) {
  const p = (n) => String(n).padStart(2, '0');
  const realScore = window.calcScore, realPick = window.pick, realAir = window.airQualityLine;
  const out = [];
  window._communitySeaTemp = 20;
  window.airQualityLine = () => (warning ? ' Air quality is poor now.' : '');
  // Northerly until 9 am, southerly after: the paragraph must name the swim hour's wind.
  const rows = (H, dir) => Array.from({ length: 48 }, (_, i) => ({
    dateTime: `2026-12-0${i < 24 ? 1 : 2} ${p(i % 24)}:00:00`, windKmh: i % 24 < 10 ? 15 : 30, windDir: i % 24 < 10 ? 0 : 200,
    swell1H: H, swell1Dir: dir, swell1P: 12, swell2H: 0, swell2Dir: 0, swell2P: 8,
    windWaveH: 0.3, windWaveDir: 60, windWaveP: 5, tideM: 1, _nsFeed: true,
    _ww: { swell1H: H + 0.5, swell1Dir: dir, swell1P: 12 },
  }));
  for (let i = 0; i < 48; i++) {
    const w = Object.assign({}, weather);
    if (weather.stormAt === i % 24) Object.assign(w, { wxCode: 95, rainProb: 80 });
    _wxMatrix[`2026-12-0${i < 24 ? 1 : 2}T${p(i % 24)}:00`] = w;
  }
  const runs = [];
  for (const E of ['Easy', 'Doable', 'Caution', 'Dangerous']) for (const C of ['Smooth', 'Ripply', 'Choppy', 'Messy'])
    for (const S of ['Steady', 'Drifty', 'Surgy', 'Washy']) for (const place of ['bay', 'point'])
      for (const [H, dir] of swells) if (!(place === 'point' && S === 'Steady')) runs.push({ E, C, S, place, H, dir });
  return (async () => {
    for (const r of runs) {
      _nsStaleSince = null;
      _matrix = rows(r.H, r.dir);
      const base = realScore(_matrix[8]);
      window.calcScore = () => ({ ...base, entry: { ...base.entry, label: r.E }, swim: { ...base.swim, label: r.C },
                                  water: { ...base.water, label: r.S, locus: r.place } });
      for (let k = 0; k < 3; k++) {
        window.pick = (a) => a[k % a.length];
        _bannerGenerated = false;
        await generateBannerSummaryLocal();
        const text = (id) => document.getElementById(id).textContent;
        out.push({ ...r, hour, wx: text('banner-wx-text'), water: _bannerWaterBase, after: text('banner-after-text'),
                   rule: summaryConflict(_bannerWaterBase + ' ' + text('banner-after-text'), _bannerFacts),
                   site: _bannerFacts.siteCheck, line: _bannerFacts.lineCheck });
      }
    }
    window.calcScore = realScore; window.pick = realPick; window.airQualityLine = realAir;
    return out;
  })();
}

const CHEER = /perfect|lovely|great today|doesn't get much better|clean start|good way|carry into|get in there|glad you live|pleasant|no rain/;
function faults(r, world) {
  const bad = [], w = r.water.toLowerCase(), all = (r.wx + ' ' + r.water + ' ' + r.after).toLowerCase();
  const say = (why, ok) => { if (!ok) bad.push(why); };
  say('breaks the app\'s own rule: ' + r.rule, !r.rule);
  say('denies the surge', r.S === 'Steady' || !/no real surge|minimal|no significant surge|isn't surging/.test(w));
  say('does not mention the drift', r.S !== 'Drifty' || /drift/.test(w));
  say('calls the entry easy', r.E === 'Easy' || !/\beasy\b|straightforward/.test(w));
  say('does not name the entry', !/Easy|Doable/.test(r.E) || w.includes(r.E.toLowerCase()) || (r.E === 'Easy' && /straightforward/.test(w)));
  say('says getting in is fine', r.E !== 'Caution' || !/not getting in|isn't the issue/.test(w));
  say('little swell doing a lot', !/very little swell[^.]*(energy|dumping|washing|lively|bouncy|means)/.test(w));
  say('sounds gentle on a rough day', !(/Surgy|Washy/.test(r.S) || /Choppy|Messy/.test(r.C)) || !/gentle|pleasant/.test(w));
  say('invents chop', /Choppy|Messy/.test(r.C) || !/chop|messy/.test(w));
  const from = r.water.match(/(?:wind chop from|kicked up by) the (\w+)/);
  say('blames the wrong wind', !from || from[1] === (r.hour === 14 ? 'SSW' : 'N'));
  say('says morning in the afternoon', r.hour !== 14 || !/morning/.test(all));
  say('says today about tomorrow', r.hour !== 19 || !/today/.test(all));
  say('leaves out the site check', !r.site || w.includes(r.site.toLowerCase()));
  say('leaves out the point line', !r.line || w.includes(r.line.toLowerCase()));
  const calm = /Easy|Doable/.test(r.E) && /Smooth|Ripply/.test(r.C) && /Steady|Drifty/.test(r.S) && !r.line;
  say('cheerful on a rough day', calm || !CHEER.test(r.after.toLowerCase() + ' ' + w));
  say('cheerful above a warning', !world.warning || !CHEER.test(all));
  say('misses the storm', !world.weather.stormAt || r.hour === 14 || /thunderstorm/.test(r.wx.toLowerCase()));
  say('fine weather before a storm', !world.weather.stormAt || r.hour === 14 || !CHEER.test(r.wx.toLowerCase()));
  return bad;
}

(async () => {
  const browser = await chromium.launch();
  const worlds = [];
  for (const hour of [6, 14, 19]) worlds.push({ hour, swells: SWELLS, weather: WEATHER.fine });
  worlds.push({ hour: 6, swells: [SWELLS[1]], weather: WEATHER.storm }, { hour: 19, swells: [SWELLS[1]], weather: WEATHER.storm });
  worlds.push({ hour: 6, swells: [SWELLS[0], SWELLS[3]], weather: WEATHER.fine, warning: true });
  const seen = new Map();
  let read = 0;
  for (const world of worlds) {
    const page = await browser.newPage({ timezoneId: 'Australia/Sydney', serviceWorkers: 'block' });
    await page.clock.setFixedTime(new Date(`2026-12-01T${String(world.hour).padStart(2, '0')}:20:00+11:00`));
    await page.route('**/*', (route) => (route.request().url() === URL_
      ? route.fulfill({ contentType: 'text/html', body: fs.readFileSync(file) }) : route.abort()));
    await page.goto(URL_, { waitUntil: 'load' });
    for (const r of await page.evaluate(write, world)) {
      read++;
      for (const why of faults(r, world)) {
        const s = seen.get(why) || { n: 0, first: r };
        s.n++; seen.set(why, s);
      }
    }
    await page.close();
  }
  await browser.close();
  for (const [why, s] of seen) {
    const f = s.first;
    console.log(`FAIL  ${why} (${s.n} times). First: ${f.hour}:00, Entry ${f.E}, Chop ${f.C}, Surge ${f.S} at the ${f.place}\n      ${f.wx}\n      ${f.water}\n      ${f.after}`);
  }
  console.log(seen.size ? `${seen.size} kind(s) of contradiction in ${read} paragraphs.` : `All ${read} paragraphs agree with the dials.`);
  process.exit(seen.size || !read ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
