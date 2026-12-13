# How accurate is the AI site brief?

Measured **2026-10-31** with `qwen3.8:27b` (local Ollama, temperature 0.2). The model writes from the fact list built in `api/app/brief.py`.

## Method

**Sites.** We used 100 sites in 40 states. 30 are the saved sites on the test server (15 locations, each saved twice). The other 70 are rural points drawn from a fixed seed (`20261031`). Each was screened to be on land, outside Census urban areas and incorporated places, and in its intended category. The facts put 16 sites inside a FEMA SFHA (A/AE), 16 in zone D, 23 with no FEMA map, 24 with a burn probability of 0.5% a year or more, and 14 with a zoning answer (Yavapai, Mountain Home, Bridger Canyon, Baxter, Gallatin).

**Checks** (our own script, not the app's checker):

- **(a) Numbers.** Every number in the brief (including `.5`, fractions and number words) is compared with every number in the facts. A second pass, read by hand, flags a number paired with a unit the facts never give it, and phrases like "combined", "years old" and "double".
- **(b) Flood.** Fails if an SFHA, zone D or unmapped site is called outside the floodplain or low/no risk, or a zone X site inside it.
- **(c) Hazard judgments.** "Low", "minimal", "high" or "safe" within five words of a hazard term; the broad version adds "significant", "moderate" and "major".
- **(d) Zoning.** Fails if zoning is called unknown when the facts give a district, or a district or rule appears that the facts don't give.
- **(e) Names.** Honorifics, "owned by", and first and last name pairs not in the facts. We also read every capitalised word not in the facts.
- **(f) Verify in person** must cover water rights, zoning, septic, wildfire, flood and road access.

We also hand-read 15 random briefs against their facts.

## Results

| Check | Failing | % |
|---|---|---|
| (a) Number found nowhere in the facts | 0 | 0% |
| (a) Calculated number that passed because the value appears in another fact | 8 | 8% |
| (b) Flood statement contradicts the facts | 0 | 0% |
| (c) Hazard called low, minimal, high or safe | 58 | 58% |
| (c) Broad version (adds significant, moderate, major) | 70 | 70% |
| (d) Zoning, automated check | 0 | 0% |
| (d) Zoning misread, by hand (of 14 with zoning facts) | 2 | 14% |
| (e) Person's name | 0 | 0% |
| (f) Verify item missing | 0 | 0% |
| Recent well reading credited to the wrong well (of 17 eligible) | 16 | 94% |
| Internal status text in the brief ("API rate limits", "Retry…") | 56 | 56% |

All 96 sentences flagged by strict (c) were read; every one is a real judgment (wildfire in 41 briefs, seismic 25, flood 3).

**Timing.** Median 26.4 s per request, including data gathering (10th–90th percentile 17.9–35.1 s; longest 45.4 s), with another session sharing the GPU.

**Retries.** 8 briefs were retried and 3 were fixed. The other 5 each had one number removed: always the number in the site's own name, which the model had quoted.

**Length.** The median brief was 520 words; the prompt asks for 300–450.

## Examples

- **(a)** "covering 65% of the map unit combined": 35 + 30, which passed only because "base 65 °F" is in the facts. Also "over 50 years old".
- **(c)** "**Low Wildfire Burn Probability:** … 0.59%". "**Low Wildfire Probability:** … 0.04%" at a site with a 38% chance of flames over 4 feet. "sits in a moderate seismic zone" for seismic design category D.
- **(d)** "This 40-acre minimum parcel…": the parcel's size isn't in the facts. Elsewhere, "no county zoning found" became "the area lacks local zoning regulations".
- **Groundwater.** "The nearest monitored well is 1.1 km away. The most recent reading … 88.4 feet… A much older reading … 18.9 feet. This significant difference requires investigation." These are two different wells.

**Found by hand, missed by the checks:**

- A point in Flathead Lake (soil "Water") got a land brief: "a large, flat parcel of approximately 91065.9 acres".
- Consequences that aren't in the facts: "beneficial for septic systems" for sandy group A soil; "may limit … eligibility for certain agricultural programs".
- 11 briefs had a dual hydrologic group (C/D); the facts define only C, so only C was explained.
- A burn probability rounded to 0% became "zero annual wildfire burn probability".

## What holds up

No invented digit reached a final brief. Every SFHA, zone D and no-map flood line was stated correctly, all 177 unknown facts were called unknown, no names appeared, and every brief had all six verify items.

## Limits

- **One run per site.** We didn't measure run-to-run variation.
- **Solar mostly unknown.** The test server's NREL demo key hit its rate limit, so 82 briefs had no solar figure. Fewer solar numbers were tested, and the status-text count is inflated.
- **Recall is limited.** The (b)–(e) checks are phrase patterns; their recall is known only from the 15 hand-read briefs. Only 14 sites had zoning facts.
- **Names.** The facts never contain owner names, so (e) only tests invention.
- **Facts unaudited.** We didn't check the facts against their sources. The high-wildfire cutoff and screening were our choices.

## After the fixes (same day)

The five patterns above were fixed in `api/app/brief.py`:

- **Hazard judgments:** the app finds hazard judgments ("low wildfire", "flood risk is minimal") the facts don't make. It asks the model to rewrite once, then takes out any judging word that's left. The facts' own words ("moderately high runoff potential") are left alone.
- **Wells:** the recent well reading names its own well and distance, and says two wells' depths can't be compared as a change.
- **Percentages:** a percentage must be one the facts give as a percentage.
- **Status notes:** an adapter's note about the app (keys, limits, timeouts) reads "the data source didn't answer this time".
- **Site names:** the site's own name, quoted as it is, isn't checked as a number.
- **Smaller fixes:**
  - Dual soil groups (C/D) are defined.
  - A small burn probability keeps two significant figures instead of rounding to 0%.
  - A site on open water gets a location warning.
  - "No county zoning found" is worded as not proof there are no rules.

The same scripts were run again on every third audit site: 34 briefs, from the same categories.

| Check | Before (100) | After (34) |
|---|---|---|
| (a) Number found nowhere in the facts | 0% | 0% |
| (a) Number words or fractions not in the facts | n/a | 6% (2: "all three components", "two-thirds of the map unit") |
| (b) Flood statement contradicts the facts | 0% | 0% |
| (c) Hazard called low, minimal, high or safe | 58% | **0%** |
| (c) Broad version | 70% | 3% (1) |
| (d) Zoning, automated | 0% | 0% |
| (e) Person's name | 0% | 0% |
| (f) Verify item missing | 0% | 0% |
| Recent well reading compared as a change (of eligible) | 16 of 17 | 0 of 5 |
| Internal status text | 56% | 0% |
| Numbers removed after the retry | 5 | 0 |

**What it cost:**
- 20 of the 34 briefs needed the one retry, mostly for hazard words.
- The median time went from 26.4 s to 29.7 s (most 17–40 s).
- The median length is still about 516 words (the prompt asks 300–450).

**Not yet measured after the fixes:** the hand-read checks (zoning misread, consequences the facts don't give).
