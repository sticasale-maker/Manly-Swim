// The numbers this check covers. To cover another one, add an entry here.
//
//   name     what a person would call it
//   cases    situations to test. Each has:
//              title   the situation
//              net     stubbed replies, { 'part of the URL': jsonBody }
//              rows    fields to put on every forecast hour
//              saved   what the phone has stored, { 'localStorage key': json }
//              expect  what must be on screen, written out by hand. Never compute it
//                      with the app's own function: a fault there would then pass.
//   refresh  (in the page, optional) re-fetches this number
//   read     (in the page) returns what is on screen, same shape as `expect`
//
// The runner reads every number after the first paint, and again after each redraw in
// run.cjs. NOW is fixed, so ages never depend on the day the check runs.
const NOW = '2026-12-28T07:10:00+11:00';

const seaCase = (title, day, satellite, temp, label) => ({
  title,
  net: { 'rest/v1/water_temp_now': [{ temp_c: 19.6, day }] },
  rows: { seaTemp: satellite },
  expect: { tile: temp.toFixed(1), satelliteLabel: label, oracle: temp },
});

const beachwatch = (forecast, issued) => ({
  beachwatch: { features: [{ properties: {
    siteName: 'South Steyne Beach', pollutionForecast: forecast, pollutionForecastTimeStamp: issued,
  } }] },
});
const pollutionCase = (title, forecast, issued, tile, dot, caution) => ({
  title, net: beachwatch(forecast, issued), expect: { tile, dot, caution },
});

module.exports = {
  NOW,
  checks: [
    {
      name: 'Sea temperature',
      cases: [
        seaCase('community reading from today', '2026-12-28', 22.3, 19.6, false),
        seaCase('community reading from yesterday', '2026-12-27', 22.3, 19.6, false),
        seaCase('community reading two days old', '2026-12-26', 22.3, 22.3, true),
        seaCase('community reading four weeks old', '2026-11-30', 22.3, 22.3, true),
        {
          ...seaCase('four weeks old, satellite only in the saved copy', '2026-11-30', null, 22.3, true),
          saved: { swim_om_cache_v3: { fetchedAt: Date.parse(NOW) - 20 * 3600e3,
            data: { hourly: { '2026-12-28T07:00': { sea_surface_temperature: 22.3 } } } } },
        },
        {
          ...seaCase('four weeks old, no satellite at all', '2026-11-30', null, 0, false),
          expect: { tile: '—', satelliteLabel: false, oracle: null },
        },
      ],
      refresh: () => fetchCommunitySeaTemp(),
      read: () => ({
        tile: document.getElementById('seaTempValSlim').textContent.trim(),
        satelliteLabel: !document.getElementById('seaTempSrc').hidden,
        oracle: _bannerFacts && _bannerFacts.seaTemp ? _bannerFacts.seaTemp.c : null,
      }),
    },
    {
      name: 'Pollution forecast',
      cases: [
        pollutionCase('issued yesterday afternoon', 'Likely', '2026-12-27T13:30:00+11:00', 'POLLUTION\nLIKELY', 'ok', true),
        pollutionCase('Unlikely, six days old', 'Unlikely', '2026-12-22T06:00:00+11:00', 'POLLUTION\nNO CURRENT FORECAST', 'warn', false),
        pollutionCase('Likely, six days old', 'Likely', '2026-12-22T06:00:00+11:00', 'POLLUTION\nNO CURRENT FORECAST', 'warn', false),
      ],
      refresh: async () => { const bw = await fetchBeachwatch(); setSrc('bw', 'ok'); renderPollution(bw); },
      read: () => ({
        tile: document.getElementById('pollutionLabel').textContent,
        dot: _srcStatus.bw,
        caution: waterQualityLine() !== '',
      }),
    },
    {
      name: 'Wind, after the North Head station went quiet',
      cases: [{
        title: 'last reading three hours old',
        expect: { wind: '10', observedLine: false, realtime: false },
      }],
      // A 25 km/h reading moved the 10 km/h forecast, then no newer one arrived.
      refresh: async () => {
        window._windObs = { tsISO: new Date(Date.now() - 3 * 3600e3).toISOString(), ageMin: 5,
          spdKmh: 25, spdMedKmh: 25, scatter: 0, gustKmh: 28, dirDeg: 180, steadiness: 1, n: 3 };
        _matrix.slice(_sliderIdx, _sliderIdx + 6).forEach((r) => {
          Object.assign(r, { _windRaw: { kmh: 10, dir: 0 }, windKmh: 25, windDir: 180, _windBlendW: 1 });
        });
        await refreshWindObsOnly('test');
      },
      read: () => ({
        wind: document.getElementById('sWind').textContent,
        observedLine: document.getElementById('sWindObs').style.display !== 'none',
        realtime: /corrected toward the live/.test(document.getElementById('swellCanvas').getAttribute('aria-label')),
      }),
    },
    {
      // Air 27, humidity 76%, app wind 28 km/h where Open-Meteo had 18, and 2 degrees of sun.
      // Vapour pressure 35.5 x 0.76 = 27.0 hPa: humidity 0.348 x 27.0 - 4.25 = +5.1.
      // Wind 28 x 0.146 = -4.1. Feels 27 + 5.1 - 4.1 + 2 = 30.0. Open-Meteo's own: 31.5.
      name: 'Feels-like and its reasons',
      cases: [
        { title: 'app wind stronger than Open-Meteo wind', rows: { windKmh: 28 },
          expect: { row: 'feels 30°: humidity 76% adds 5°, wind 28 km/h takes off 4°, sun adds 2°', bar: '30°', strip: '30' } },
        { title: 'no wind forecast', rows: { windKmh: null },
          expect: { row: 'feels 31°', bar: '31°', strip: '31' } },
      ],
      refresh: () => {
        const time = _matrix.map((r) => r.dateTime.replace(' ', 'T').slice(0, 16));
        const all = (v) => time.map(() => v);
        _wxMatrix = parseOMWeather({ hourly: { time, temperature_2m: all(27), relative_humidity_2m: all(76),
          apparent_temperature: all(31.45), wind_speed_10m: all(18) } }).hourly;
        const h = _matrix[_sliderIdx];
        renderSnapshot(h, wxLookup(h.dateTime));
      },
      read: () => ({
        row: document.getElementById('sandAirDetail').textContent,
        bar: document.getElementById('wxBarFeels').textContent,
        strip: document.getElementById('wxFeels').textContent,
      }),
    },
    {
      name: 'Oceanside swell',
      cases: [
        { title: 'hour between two 3-hourly WillyWeather hours', expect: { height: '1.5', period: '11s period' } },
      ],
      refresh: () => {
        _matrix.forEach((r, i) => {
          r._ww = i % 3 ? { swell1H: null } : { swell1H: 1.5, swell1Dir: 180, swell1P: 11 };
        });
        renderSnapshot(_matrix[_sliderIdx], null);
      },
      read: () => ({
        height: document.getElementById('sSwell1OceanH').textContent,
        period: document.getElementById('sSwell1OceanP').textContent,
      }),
    },
    {
      name: 'Oceanside swell, no WillyWeather forecast',
      cases: [{ title: 'days 8 to 10', rows: { _swellOnly: true, _ww: { swell1H: 1, swell1Dir: 90, swell1P: 8 } }, expect: '—' }],
      read: () => document.getElementById('sSwell1OceanH').textContent,
    },
    {
      name: 'Tide graph',
      cases: [{ title: 'day after the last known turn of the tide', expect: { card: '1.00', graph: '1.00 m' } }],
      refresh: () => {
        const t = Date.parse(_sydTodayStr() + 'T00:00:00');
        _tidePts = [{ ts: t - 12 * 3600e3, h: 1.6 }, { ts: t - 6 * 3600e3, h: 0.3 }];
        _selectedDay = _sydTodayStr();
        renderSnapshot(_matrix[_sliderIdx], null);
        renderTideGraph();
      },
      read: () => ({
        card: document.getElementById('sTide').textContent,
        graph: document.getElementById('tideNowH').textContent,
      }),
    },
  ],
};
