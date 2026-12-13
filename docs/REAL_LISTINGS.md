# Havenland on real land listings

A run of the whole API (place search → county parcel → site data → fit → soil map) on six land listings found on public listing sites, October 2026. The script is a one-off and isn't kept in the repo. The steps it calls are `GET /geocode`, `POST /sites`, `GET /parcels/at`, `PATCH /sites/{id}` (boundary + parcel_source), `GET /sites/{id}/data`, `/fit` and `/soils/map`. Recorded answers from these runs back the tests in `api/tests/test_parcels.py` and `api/tests/test_geocode.py`. Owner fields in the recorded parcels are redacted, and Havenland never reads or stores them.

Listing figures are as the pages showed them. Everything else is what Havenland's sources said on 2026-10-26.

## Results

| Listing | Listing says | Found by | County parcel | Assessor / mapped acres | Matches? |
|---|---|---|---|---|---|
| 3655 W Oak View Ln, Prescott AZ ([landbrokermls](https://www.landbrokermls.com/property/237812907/4-27-acres-of-land-for-sale-in-prescott-az)) | 4.27 ac, $299,900 | Yavapai County address points | 100-17-015G, zoning R1L-175 | 4.27 / 4.27 | Yes |
| 13655 N Pheasant Run, Prescott AZ ([landbrokermls](https://www.landbrokermls.com/property/999288733/21-81-acres-of-land-for-sale-in-prescott-az)) | 21.81 ac, $392,550, "proposed split" | Yavapai County address points | 300-28-092C, zoning R1L-10A | 38.02 / 38.79 | The parent parcel, before the split. The listing is part of it |
| 1321 Webber Rd, Mountain Home AR ([acrevalue](https://www.acrevalue.com/land-for-sale-near-me/1321-webber-road-mountain-home-ar-72653/b88ceaf7-f553-4243-a365-710d01bd624a/)) | 21.7 ac horse ranch, $549,995 | Arkansas situs address points | 001-06823-000 (Baxter) | 21.69 / 12.43 | Assessor acreage matches. The state's outline is a 5-corner box that misses the barn and arena, and Havenland flags the gap |
| 3044 Buford Cutoff, Mountain Home AR ([landsearch](https://www.landsearch.com/properties/3044-buford-cutoff-mountain-home-ar-72653/5238016)) | 17.5 ac with shop-home, $399,900 | Census geocoder (interpolated) | 001-07601-010 (Baxter) | 9.81 / 10.21 | No: probably one of two parcels, or the interpolated point is off. The state has no point for this house number |
| 12598 Old Coach, Three Forks MT (via [landbrokermls, Gallatin County](https://www.landbrokermls.com/property-search/mt-gallatin-county-land-for-sale)) | 10 ac, $89,000, buyer adds power, well, septic | Montana address points | 06120906101010000 (Gallatin), Ponderosa Pines lot 882 | 9.988 / 9.95 | Yes |
| 187 Beers Lane, Mountain Home AR ([acrevalue](https://www.acrevalue.com/land-for-sale-near-me/187-beers-lane-mountain-home-ar-72653/473652a6-b25e-4a61-86f5-a4bc251468f9/)) | 21.4 ac with home, $1,750,000 | Not found | — | — | No geocoder or address point has this address. Drop a pin instead |

What the rest of the pipeline said (homestead checks):

| Listing | Septic (NRCS, share of the parcel) | Flood | Seismic | Depth to water, nearest monitored well |
|---|---|---|---|---|
| Oak View | 100% very limited (Lonti): **fail** | Zone X | SDC C | 224.7 ft |
| Pheasant Run | 88% somewhat limited (Abra), 12% very limited: **watch** | Zone X | SDC C | 110.5 ft |
| Webber Rd | 100% very limited (Nixa, Doniphan): **fail** | Zone X | SDC D | 208.0 ft |
| Buford Cutoff | 100% very limited (Doniphan, Arkana): **fail** | Zone X | SDC D | 40.0 ft |
| Old Coach | 83% very limited (Busby), 17% somewhat limited (Birney): **watch** | Zone D (not studied): **unknown** | SDC D | 231.9 ft |

"Very limited" is NRCS's rating for a conventional trench field, so these sites need a perc test and maybe an engineered system. It does not mean "unbuildable".

## What the run changed

- **Address points come first.** Where a state or county publishes them (Yavapai County AZ, Montana, Arkansas), a street address is now read from the house's own point before OpenStreetMap. Nominatim had put 1321 Webber Rd about 550 m from the house, and that point landed on a neighbouring 41.7-acre parcel. A point must also be in the town the search names, so the same address in another town isn't taken.
- **No-match searches aren't cached.** Four of the six addresses had a cached "nothing found" from before the fallbacks existed (or from a fallback outage). Now only answers with places are cached.
- **The County parcel preview is drawn and zoomed to** before you accept it. Earlier the map stayed where it was, and a 10-acre lot was a few pixels across.
- **Legal descriptions don't repeat the subdivision** when the description already names it (Montana).
- Local caches (`data/parcels/`, `data/soils/`) are gitignored. A few had been committed by mistake.

## Known gaps

- Coverage is three places. Other counties publish parcels too, but each one has its own field names. Adding a service takes one entry in `app/parcels.py` (and `ADDRESS_POINTS` in `app/geocode.py`) plus a recorded test.
- Statewide maps can be coarse (Webber Rd). When the assessor and the map disagree by more than 10%, Havenland says so. It does not pick one.
- A listing can be part of a parcel (a split) or several parcels together. Havenland shows the parcel at the pin. Compare its acres with the listing's.
- Cold calls to USGS elevation and Open-Meteo sometimes time out on the first try and succeed on reload. Without a key, solar hits the NREL `DEMO_KEY` rate limit after a few sites.
