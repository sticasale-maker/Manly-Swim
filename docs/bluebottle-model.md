# Bluebottle forecast band — model & provenance

Cabbage Tree Bay / South Steyne, Manly. `BBF_` system in `index.html`. Last updated 2026-12-09.

A short, honest record of where the numbers come from, so the model's justification lives in the
repo rather than in a chat log. This band is a wind-driven forecast and is entirely separate from
the community photo-report system (`BB_`/Supabase).

## 1. What it does

Bluebottles (*Physalia* spp.) are wind-drifted surface sailors, so their arrival on a beach is
governed by onshore wind, not by waves or water temperature. The card:

1. projects the forecast wind onto the bay's shoreline orientation (`BBF_ASPECT = 82°`, ENE),
   keeping only the onshore component (`max(0, cos(windFrom − 82°)) × speed`);
2. averages that onshore component over the 24 hours up to the selected time (`BBF_WINDOW_H`); no
   reading (grey) unless the readings reach back 18 h and the newest is under 3 h old;
3. maps the result to a four-band scale — displayed **Low / Moderate / High / Extreme**
   (internal keys `low/building/elevated/high` unchanged) — via thresholds `[8, 12, 17] km/h`
   in the app's own WillyWeather units;
4. caps the band in the cooler months, when few bluebottles are offshore to arrive.

It reports **relative risk** (how a day compares with an average day), not an absolute probability.

### Display: one colour per day (not part of the fit)

Steps 1–4 are the calibrated per-hour model. The **card** is a 5-day strip — one colour per day,
not a slider-following hour, because stamping a band with a clock time would imply a resolution the
model doesn't have. A day's colour is its **worst reading**: the maximum across the day of the
per-hour band. Each hourly value is already a 24-hour trailing mean of onshore wind, so a single gust
can't spike it — it takes a sustained onshore push to move — and taking the day's
maximum then answers "do conditions favour arrival at any point today?" while the smoothing keeps a
fluke from turning a whole day red. This aggregation changes no threshold, multiplier, or cap; it
only summarises the per-hour output to a day. A day past the wind-forecast horizon (the wind feed is
shorter than the swell outlook) shows a neutral "no reading", never a green Low.

**Display changes (2026-08-03).** Two presentation-only edits, neither touching the fitted
coefficients, relative risks, or the seasonal cap: (a) the first warm band's entry threshold was
raised from **2 → 4 km/h** mean onshore. At 2 km/h the band fired on near-calm days (observed live:
a 2.1 km/h day) with no bluebottles, which eroded credibility; 4 km/h clears those to Low while
keeping genuine onshore days warm. This is display conservatism layered on top of the fit, not a
re-estimation. (b) The four display labels were renamed to a fire-danger-style escalating scale
(**Low / Moderate / High / Extreme**, was Low / Building / Elevated / High) so the current band's
place in the full spectrum is self-evident. The internal band **keys** (`low/building/elevated/high`)
— and every reference to them in §4 below — are unchanged.

**Display changes (2026-08-04) — the card became a continuous chart.** The per-day tiles were
replaced by a single **4-hourly area chart** of the risk position riding the Low→Extreme colour
bands, across ~7 days (yesterday + today + 5), with a "now" marker. Each plotted point is the
**worst (max) risk in its 4-hour bin**, so a short onshore peak is never smoothed away
(conservative). Display-only, no model impact.

**MODEL change (2026-08-04) — season is now MULTIPLICATIVE, not a hard cap.** Step 4 used to
**clip** the wind band to a monthly ceiling (`bi = min(bi, BBF_SEASON_CAP[m])`), which produced a
flat plateau on windy out-of-season days. It now **multiplies** instead: `pos = windPos ×
BBF_SEASON_MULT[m]`, a single continuous likelihood (wind effect × monthly abundance factor),
`BBF_SEASON_MULT = [1.0,1.0,0.9,0.6,0.35,0.2,0.15,0.2,0.9,1.0,1.0,1.0]` (Jan→Dec; spring lifted
on 2026-10-09, see §5). So a windy
July day (that would read Extreme in January) eases smoothly down to Low instead of hitting a
ceiling. This **changes the verdict**, not just the chart: deep-winter windy days that the cap
floored at "Moderate" now read Low — arguably more honest (winter is near-zero). The wind
thresholds (then `[4,6,12]`) and the relative-risk multipliers were **unchanged**; only the wind↔season
*combination* changed (clip → multiply). `BBF_SEASON_CAP` is retained in code for reference but no
longer read. The `BBF_SEASON_MULT` values share the cap's validated seasonal shape (Bourg et al.
2022: ~50% summer, near-zero winter) but are an approximate envelope — retune against the monthly
abundance in `data/obs_sydney.csv` if a precise fit is wanted. The dashed "seasonal cap" chart line
was removed (there is no hard cap to mark).

**MODEL change (2026-12-09, owner) — 24 h window, new thresholds.** Step 2 averaged the past
**3 h**; it now averages the past **24 h** (`BBF_WINDOW_H`), and step 3's thresholds moved from
`[4, 6, 12]` to **`[8, 12, 17]` km/h**. Why:
- *The 3 h choice rested on a flawed sweep.* The July fit (`Bluebottle_phase1.py`) scored
  background days at 08:00 while cases were scored at their observation time, which favours short
  windows (it gave 3 h 0.81, 24 h 0.72). Against same-clock-hour controls the order reverses (§5).
- *Skill.* Same-hour AUC at the bay climbs from 0.77 at 3 h to a plateau from 18 to 36 h (0.80 at
  24 h) and falls by 72 h (0.75). Across 456 sighting-days at 21 Sydney beaches (iNaturalist to Dec
  2026) 24 h beats 3 h by +0.03 to +0.04. 24 h also matches the one-day lead in Bourg et al. (2022)
  and Hewitt et al. (2026), and the shelf-crossing time at 1.7–2.7 % of the wind.
- *The old card had stopped discriminating.* With `[4, 6, 12]` on a 3 h mean, the day colour was
  Extreme on ~72 % of Sep–Mar days (16 years of ERA5) and on 45 of the last 60 days, and its measured
  day-colour LRs at the bay were 0.06 / 0.62 / 0.83 / 2.06 against the labelled 0.4 / 1.3 / 2.3 / 3.3.
- *Thresholds.* `[8, 12, 17]` are the rounded quartiles (8.4 / 12.3 / 16.9 km/h) of each day's worst
  24 h reading on those 456 sighting-days, i.e. the July rule applied to the quantity the card shows,
  in the app's units: ERA5 open-ocean onshore × 0.909, the median ratio of daily maxima between the
  app's logged WillyWeather wind and that ERA5 cell over 54 days (Oct–Dec 2026). Sep–Mar day colours
  are then Low 35 % / Moderate 23 % / High 26 % / Extreme 16 %.
- *Multipliers kept.* The bay's measured day-colour LRs are now 0.16 / 1.57 / 2.58 / 3.39 (§5), in step
  with the displayed 0.4 / 1.3 / 2.3 / 3.3×, so the labels stand. Across the 21 beaches they are
  0.48 / 1.64 / 2.06 / 2.12: same order, flatter at the top (owner kept the labels, 9 Dec 2026).
- *Coverage guards* (`BBF_MIN_BACK_H` 18, `BBF_MIN_READINGS` 6, `BBF_MAX_LAG_H` 3): a mean over the
  first hours of the matrix, or one carried past the end of the wind forecast, is not a 24 h reading,
  so it shows grey. The 3 h window already stopped 2 h past the last wind; this keeps that.
Season multiplier, 82° aspect, the day = worst-reading rule and the 4-hourly chart are unchanged.
Derivation (owner's Drive, not in this repo): `data-exports/bluebottle-24h-2026-12-09/`, with the
proposal, the scripts and their results (`candidates.json`, `thresholds.json`, `window_sweep.json`).

## 2. Source data

- **Sightings:** iNaturalist, genus *Physalia*, queried by taxon within a Sydney bounding box
  (Cronulla → Palm Beach). Not the hand-curated project #115085 (only ~400 manually added); the
  full taxon query returned 718 records, **705** after removing location-obscured
  (`geoprivacy = obscured`, fuzzed to ~20 km). File: [`data/obs_sydney.csv`](data/obs_sydney.csv),
  committed alongside this doc. Columns: `id, lat, lng, geoprivacy, observed_on,
  time_observed_at, place_guess`. Six records carry no usable `observed_on` and drop out of every
  date-based figure below. Observation records are from iNaturalist contributors — see
  <https://www.inaturalist.org> for per-record attribution and licence terms.

  Run [`verify_bluebottle_data.js`](verify_bluebottle_data.js) to reproduce the counts in this
  section straight from the CSV. As of 2026-07 all four data claims (705 / all-open / 556 / 443)
  reproduce exactly.
- **Cabbage Tree Bay subset:** 48 records (36 distinct sighting-days), 2011–2026.
- **Wind:** Open-Meteo — ERA5 reanalysis archive, cross-checked against the higher-resolution
  Historical Forecast model (~2–11 km). The two gave identical skill: bluebottle drift is
  synoptic-scale, so wind-field resolution doesn't change the result. `wx_cache/`.
- **Modelled span:** 2021–2026, where hourly wind is available (556 records → 443 stranding-days
  after collapsing same-day/same-beach reports).

## 3. Method

A **matched case–control** design: each stranding-day is compared with random typical days at the
same beach cluster (3 controls per case). This controls for observation effort (where people look)
and isolates the temporal wind signal. Because iNaturalist is presence-only, the design yields
**relative risk, not calibrated probability** — the honest fix for absolute probability is
"none-seen" data, which the app's community reports can supply over time. Skill is measured by AUC
under **year-blocked cross-validation** (test folds held out by year, so temporally autocorrelated
events can't leak).

## 4. How each parameter was set

- **Window (24 h since 2026-12-09; was 3 h):** the July sweep `[1, 2, 3, 6, 9, 12, 24, 48] h` put the
  peak at 1–6 h, but scored background days at 08:00 and cases at their observation time, which
  favours short windows. With same-clock-hour controls (`docs/rerun_bluebottle_skill.py`, now
  `[1 … 72] h`) AUC is flat from 18 to 36 h and falls by 72 h; 24 h sits mid-plateau. See §1.
- **Aspect (82°):** set from the bay's orientation (ENE open exposure), cross-checked against the
  site's own fetch geometry (`CHOP_FETCH_M`, exposure peak NNE) and validated empirically — a
  fetch-by-direction weighting scores the same as the plain 82° cosine (0.79 vs 0.78), so the
  simple cosine at 82° is retained. Tuning knob.
- **Thresholds (8 / 12 / 17 km/h since 2026-12-09):** the rounded quartiles of each day's worst 24 h
  onshore reading on 456 sighting-days at 21 Sydney beaches, in app (WillyWeather) units; see §1.
  History: July fit 2 / 6 / 12 on prior-3 h onshore (stranding-day quartiles ≈ 1.4 / 7.8 / 13.4
  km/h); first edge raised 2 → 4 on 2026-08-03 (display conservatism).
- **Multipliers (0.4 / 1.3 / 2.3 / 3.3×):** each band's stranding-day share divided by the overall
  stranding-day share in the matched set — i.e. relative risk versus a typical day at the same
  beach, over 2021–2026. Because the matched set is 1 : 3.7 case:control (not the true base rate),
  these are **relative, not absolute** — hence "× a typical day," never "%".
- **Seasonal cap:** derived from monthly distinct-stranding-day counts (the abundance envelope).
  Cap = High for Oct–Mar, Elevated for Apr/Sep, Building for May–Aug. The shape matches the
  peer-reviewed year-round lifeguard record (Bourg et al. 2022: ~50% of beachings in summer at
  Maroubra, 47% at Coogee; winter very infrequent, 3% and 10%), so it is not an observation-effort
  artifact; the exact winter cut-offs are approximate. **But see §5a:** the bay's own record and
  Hewitt et al. (2026) both peak in spring, which this envelope under-weights.

  > **The stated cut-offs don't reproduce the shipped cap.** This doc originally gave the rule as
  > High ≥ 0.6, Elevated 0.3–0.6, Building < 0.3 on a max-normalised factor. Run against
  > `data/obs_sydney.csv` that rule yields `[3,2,3,1,1,1,1,1,1,3,2,2]`, not the shipped
  > `[3,3,3,2,1,1,1,1,2,3,3,3]` — Feb, Apr, Sep, Nov and Dec all come out one band lower.
  >
  > The likely cause is the normaliser: October carries 107 distinct stranding-days against
  > January's 68, so dividing by the maximum lets one exceptional month depress every other
  > month's factor. A mean- or median-normalised envelope, or a peak-season grouping done by eye
  > against the literature, all give something closer to the shipped values.
  >
  > **The shipped cap is retained**, for two reasons: it matches the Oct–Mar summer dominance in
  > Bourg et al., and in all five disagreeing months it is the *more* cautious of the two — it
  > warns where the arithmetic rule would not. The threshold arithmetic is what's unreliable here,
  > not the cap. Recorded rather than quietly corrected, because the next person to retune this
  > will otherwise rediscover the same gap. `verify_bluebottle_data.js` prints the comparison.

## 5. Validation (9 Oct 2026; window and thresholds re-run 9 Dec 2026)

Reproducible from the repository: `docs/rerun_bluebottle_skill.py` (bay skill),
`docs/rerun_bluebottle_extras.py` (waves, swell, Stokes) and `analysis/bluebottle/`
(year-blocked harness, month term). Wind: ERA5 hourly 10 m, open-ocean cell 33.75°S 151.50°E.

- **Design.** Cases: 40 sighting-days (51 iNaturalist records within 800 m of the bay),
  2011–2026, at the day's first observation time (noon for 5 days with none). Controls: every
  other day of 2010–2026 at the same clock hour (±3 days around cases excluded), so the sea-breeze
  cycle cancels; and a same-season design (±30 days of year) that removes the annual wind cycle.
- **Cabbage Tree Bay: AUC 0.80 (90% CI 0.76–0.84)** for 24 h onshore at 82° vs every day; **0.71 (90% CI 0.65–0.77)** vs same
  season. Wind speed alone 0.52: direction carries all the skill. Other radii and the coastal ERA5
  cell give 0.76–0.81. The operational score (wind × season) at the sighting hour scores **0.82**;
  the day colour the card shows (each day's worst reading, four colours) scores **0.79**. All in
  ERA5 scaled ×0.909 to app units where a threshold is involved; AUCs do not depend on it.
  Nothing is fitted on these cases, so no cross-validation is needed for this number.
- **Year-blocked held-out, 3 h model** (`analysis/bluebottle/bb_aspect_refit.py`: folds = the case's year,
  controls travel with their case, day-max feature on both sides): 0.66 across 21 beaches, 0.72
  for the Cabbage Tree Bay rows (23 cases).
- **Window:** AUC 0.77 at 3 h, 0.80 at 18 h, 0.80 at 24 h, 0.80 at 36 h, 0.75 at 72 h (every day); same
  season 0.69 / 0.72 / 0.71 / 0.70 / 0.64. A plateau from 18 to 36 h, matching the one-day lag in
  Bourg et al. (2022) and the day-before mean in Hewitt et al. (2026). The model uses 24 h.
- **Aspect (24 h):** optimum 75° vs every day, 70° vs same season; 82° is within 0.01 of both. Kept.
- **Season.** 14 of the 40 bay sighting-days fall in Sep–Oct, spread over ten years, matching the
  spring peak in Hewitt et al. (2026). `BBF_SEASON_MULT` was lifted for Sep–Nov on 9 Oct 2026
  (owner): Sep 0.9, Oct 1.0, Nov 1.0, winter unchanged. On the 3 h model, bay AUC of the operational
  band 0.750 → 0.766; 21-beach year-blocked held-out 0.671 → 0.681. A month term learned from the data adds no
  held-out lift (`analysis/bluebottle/month_term.py`: bay wind 0.720, wind + month 0.681, wind ×
  in-fold abundance 0.687): presence-only records cannot separate abundance from observer effort.
- **Band likelihood ratios** (share of sighting-days ÷ share of all other days, ≈ relative risk).
  Day colours as the card shows them: Low / Moderate / High / Extreme **0.16 / 1.57 / 2.58 / 3.39**
  (n = 4 / 9 / 15 / 12 sighting-days), against the displayed 0.4 / 1.3 / 2.3 / 3.3×. The 24 h wind band at the
  sighting hour, before the season factor: 0.25 / 2.23 / 2.75 / 3.37.
- **Waves, swell, Stokes drift.** Swell height scores 0.34 (sighting-days have *smaller* swell:
  median 0.7 m vs 1.0 m) and mean period 0.38: sighting-days are short wind-sea days. Onshore swell
  Stokes drift scores 0.56. Total onshore Stokes drift (u_s ≈ π³Hs²/(gT³)) is a median 1.7 cm/s on
  sighting-days against 7–11 cm/s of wind drift (1.7–2.66 % of the 24 h onshore U10), about 22 % of the surface
  drift, but two-thirds of it is wind-sea Stokes that moves with the wind. Wind drift + onshore
  Stokes scores 0.798 vs 0.802 for wind alone: no case for a wave term on this record.
- **Independent corroboration:** onshore wind is the primary driver of *Physalia* beachings in
  the peer-reviewed literature (Bourg et al. 2022; Hewitt et al. 2026).

## 6. Limitations

- **Relative, not absolute.** Even "High" is an elevated likelihood, not a certainty; the most
  stranding-prone days are far from guaranteed. There is deliberately no "100%".
- **Winter cut-offs approximate** (shape solid, magnitude to be refined with local reports).
- **Bay sample is small** (40 sighting-days) — a rare wind-decoupled event could sit below detection.
- **Surface currents unmodelled.** The East Australian Current and local eddies add non-linearity
  wind alone can't capture; this is a wind-drift model, not full transport.
- **Rip currents** (a known beach-scale predictor) can't be fed — no forecast product exists.

## 7. References

- Bourg N., Schaeffer A., et al. (2022). *Driving the blue fleet: temporal variability and drivers
  behind bluebottle beaching.* PLoS ONE 17(3): e0265593.
  [doi:10.1371/journal.pone.0265593](https://doi.org/10.1371/journal.pone.0265593)
- Hewitt D.E., Schaeffer A., Lawes J.C., Kelly S., Poore A.G.B., Roughan M., Ajaz S.,
  Ingleton T.C., Pitt K.A. (2026). *Blowin' in the wind: onshore winds drive the occurrence of
  bluebottles (Physalia spp.) at east Australian beaches.* Ocean & Coastal Management 271: 107931.
  [doi:10.1016/j.ocecoaman.2025.107931](https://doi.org/10.1016/j.ocecoaman.2025.107931)
- Lee D., Schaeffer A., Groeskamp S. (2021). *Drifting dynamics of the bluebottle (Physalia
  physalis).* Ocean Science 17: 1341–1351 (drift angle corrected in the 2022 corrigendum).
- iNaturalist (genus *Physalia* observations, Sydney). <https://www.inaturalist.org>
- Open-Meteo ERA5 reanalysis & Historical Forecast API. <https://open-meteo.com>
