// Checks that a number on screen stays right when the page redraws.
//
// Why: in December 2026 the sea temperature tile opened on the right figure, then every
// redraw put a weeks-old reading back under the "satellite" label. Nothing caught it.
//
// Opens index.html in Chromium with every outside request stubbed or blocked, so it
// needs no network and touches no live data.
//
//   node tests/live-numbers/run.cjs [path/to/index.html]
const fs = require('fs');
const path = require('path');
const { isDeepStrictEqual } = require('util');
const { chromium } = require('playwright');
const { NOW, checks } = require('./checks.cjs');

const file = path.resolve(process.argv[2] || path.join(__dirname, '../../index.html'));
const URL_ = 'https://app.viz.net.au/Manly-Swim/';

// Each runs in the page, in this order, and every number is read after each one.
const REDRAWS = [
  ['first paint', () => generateBannerSummaryLocal()],
  ['hour redrawn', () => renderSnapshot(_matrix[_sliderIdx], wxLookup(_matrix[_sliderIdx].dateTime))],
  ['hour changed', () => { _sliderIdx += 3; renderSnapshot(_matrix[_sliderIdx], wxLookup(_matrix[_sliderIdx].dateTime)); }],
  ['number re-fetched', null],
  ['hour redrawn after re-fetch', () => renderSnapshot(_matrix[_sliderIdx], wxLookup(_matrix[_sliderIdx].dateTime))],
];

async function openApp(browser, testCase) {
  const page = await browser.newPage({
    viewport: { width: 400, height: 850 }, timezoneId: 'Australia/Sydney', serviceWorkers: 'block',
  });
  await page.clock.setFixedTime(new Date(NOW));
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url === URL_) return route.fulfill({ contentType: 'text/html', body: fs.readFileSync(file) });
    const hit = Object.keys(testCase.net || {}).find((k) => url.includes(k));
    return hit ? route.fulfill({ headers: cors, json: testCase.net[hit] }) : route.abort();
  });
  await page.goto(URL_, { waitUntil: 'load' });
  return page;
}

// A calm, plausible forecast: 48 hours from midnight.
function putForecast(extra) {
  const day = _sydTodayStr();
  const start = Date.parse(day + 'T00:00:00');
  const p = (n) => String(n).padStart(2, '0');
  _matrix = Array.from({ length: 48 }, (_, i) => {
    const d = new Date(start + i * 3600e3);
    return Object.assign({
      dateTime: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:00:00`,
      swell1H: 1, swell1Dir: 90, swell1P: 8, swell2H: 0, swell2Dir: 0, swell2P: 8,
      windWaveH: 0.3, windWaveDir: 45, windWaveP: 4, windKmh: 10, windDir: 0, tideM: 1,
      _nsFeed: true,
    }, extra);
  });
  _sliderIdx = new Date().getHours();
}

(async () => {
  const browser = await chromium.launch();
  const failures = [];
  let reads = 0;
  for (const check of checks) {
    for (const c of check.cases) {
      const page = await openApp(browser, c);
      const fail = (step, why) => failures.push(`${check.name}, ${c.title}, ${step}: ${why}`);
      try {
        await page.evaluate((saved) => {
          for (const k in saved) localStorage.setItem(k, JSON.stringify(saved[k]));
        }, c.saved || {});
        await page.evaluate(putForecast, c.rows || {});
        if (check.refresh) await page.evaluate(check.refresh);
        for (const [step, act] of REDRAWS) {
          const run = act || check.refresh;
          if (!run) continue;
          const ok = await page.evaluate(run);
          if (/^hour/.test(step) && ok === false) fail(step, 'the page refused to redraw');
          const got = await page.evaluate(check.read);
          reads++;
          if (!isDeepStrictEqual(got, c.expect)) {
            fail(step, `shows ${JSON.stringify(got)}, should be ${JSON.stringify(c.expect)}`);
          }
        }
      } catch (e) {
        fail('could not finish', e.message.split('\n')[0]);
      }
      await page.close();
    }
  }
  await browser.close();
  failures.forEach((f) => console.log('FAIL  ' + f));
  console.log(failures.length ? `${failures.length} problem(s).` : `All ${reads} readings right.`);
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
