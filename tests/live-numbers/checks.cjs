// The numbers this check covers. To cover another one, add an entry here.
//
//   name     what a person would call it
//   cases    situations to test. Each has:
//              title   the situation
//              net     stubbed replies, { 'part of the URL': jsonBody }
//              rows    fields to put on every forecast hour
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
      ],
      refresh: () => fetchCommunitySeaTemp(),
      read: () => ({
        tile: document.getElementById('seaTempValSlim').textContent.trim(),
        satelliteLabel: !document.getElementById('seaTempSrc').hidden,
        oracle: _bannerFacts && _bannerFacts.seaTemp ? _bannerFacts.seaTemp.c : null,
      }),
    },
  ],
};
