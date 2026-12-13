# Havenland outside the US: where it stands, what's missing, what to do next

*2026-10-27. Covers parcel lookup abroad (shipped), the data each Site Card row would need outside
the US, and the land-law research. The full research, with a source on every claim, is
[research/land-laws-2026-10.md](research/land-laws-2026-10.md). None of it is legal advice, and
under rule 5 none of it goes in the UI as fact unless it comes from a sourced API.*

## 1. What works abroad today

- **Place search.** A search with no match in the US is asked again worldwide (Nominatim).
  `GET /geocode?country=all` searches everywhere; `country=fr` searches one country.
- **Parcel lookup** (`app/cadastres.py`) in 20 national or state cadastres, all free with no
  key, each verified live on 2026-10-26 and tested against its recorded answer
  (`api/tests/test_cadastres.py`):

  | Where | Service | Register area? |
  |---|---|---|
  | France | IGN API Carto (Parcellaire Express) | yes |
  | Netherlands | Kadaster BRK on PDOK (OGC API) | yes |
  | Poland | GUGiK ULDK | no |
  | Spain (not Navarra or the Basque Country) | Catastro INSPIRE WFS | yes |
  | Czechia | ČÚZK INSPIRE WFS | yes |
  | Germany: NRW, Brandenburg, Hessen, Berlin | ALKIS WFS | yes |
  | Estonia | Maa- ja Ruumiamet | yes, plus intended use |
  | Portugal (where the cadastro predial exists) | DGT INSPIRE WFS | yes |
  | Flanders | Digitaal Vlaanderen Adpf | no |
  | Norway | Kartverket eiendom API | no |
  | Switzerland | geo.admin.ch CadastralWebMap | no |
  | New Zealand | LINZ Primary Parcels (LINZ's own ArcGIS) | yes (survey area) |
  | Australia: Queensland, NSW, ACT, Victoria | state cadastres | QLD only; ACT gives the zone |
  | British Columbia | ParcelMap BC (DataBC WFS) | no |

  A parcel record carries `country` (ISO 3166-1). The panel, report, packet and Compare say
  "the cadastre" and "the land register" instead of "the county" and "the assessor's roll", and
  US water-rights advice isn't shown abroad.
- **Site Card abroad** (checked on a French site, 2026-10-26): elevation and slope (Copernicus),
  solar (PVWatts ran on NSRDB's international Meteosat weather), 10-year climate (Open-Meteo
  ERA5) and the nearest town (GeoNames) answered. Roads and water come from OpenStreetMap, which
  is global, but Overpass was busy during the check (502), so that row wasn't confirmed; the tree
  layer (Meta/WRI canopy) is global but wasn't tried. The US-only rows say "none here" with a
  note. The USGS seismic service answers abroad
  with an "out of bounds" error; since 2026-10-26 that reads "outside the mapped US regions".

## 2. What each US-only row would need

The stand-ins below are leads from the research and general knowledge, **not yet checked live**;
verify each one's endpoint and licence before building an adapter (rule 6: each gets a test).

| Row | US source | Open global or regional stand-in | Notes |
|---|---|---|---|
| Soils, septic suitability | NRCS SSURGO | ISRIC SoilGrids 250 m (CC BY 4.0) for texture and depth; ESDAC in Europe | No global source rates septic fields: say "unknown" and send people to the local percolation test |
| Flood | FEMA NFHL | EU: national flood maps (England EA, France Géorisques API, Germany Länder); global: JRC flood hazard maps (CC BY 4.0) | Géorisques is keyless and also gives clay shrink-swell, radon and seismic zone |
| Wildfire | USFS Wildfire Risk | EU: EFFIS; Australia: state bushfire-prone land layers (NSW, VIC open) | Australian BAL ratings are the closest match to the US view |
| Groundwater | USGS wells | France ADES/BRGM (Hub'Eau API, open); England EA; elsewhere mostly none | Hub'Eau is keyless |
| Frost dates, wind | NOAA normals | Open-Meteo ERA5 already gives daily temperatures and wind: frost dates can be computed from it | One source for every country |
| Climate ahead | NOAA LOCA2 via CMRA | Copernicus CDS (free account), or Open-Meteo's CMIP6 API | Open-Meteo is keyless |
| Seismic | USGS ASCE 7-22 | Eurocode 8 national annex maps; GEM global hazard (CC BY-NC-SA: non-commercial, flag) | Skip abroad until a clean licence is found |
| Load profile | NREL ResStock (by county) | None comparable. Keep the appliance list; drop the county profile abroad | |
| Zoning | county services where open | France GPU (API Carto), Switzerland ÖREB, Denmark Plandata, NSW and Victoria planning layers, England planning.data.gov.uk | See section 4 |

Units: the app keeps acres internally and every area already shows hectares beside it. Abroad,
lengths in the plans and the packet are still feet first: a metric display switch is a separate
task.

## 3. The land-law findings that matter for the product

Short version per country; the research doc has the sources and dates.

- **Building a new house on rural land is the main gate, more than who may buy.** In England,
  Germany, Czechia, Switzerland and the Netherlands a non-farmer can rarely build a new house in
  the countryside. France restricts it in PLU zones A and N and where the commune has no plan
  (RNU). Spain, Portugal and Italy leave it to regions and reserves (RAN/REN in Portugal). Poland
  was the most open but tightened on 31 Aug 2026 outside the new municipal infill areas.
  Canada, Australia and New Zealand allow it on rural lots that meet the local minimum size.
- **Foreign buyers:**
  - Barred from freehold land: Thailand, the Philippines, Indonesia and Vietnam (leases or use
    rights only).
  - Approval needed: Australia (FIRB, and vacant land must be built on within 4 years);
    Switzerland (Lex Koller); Denmark (5 years' residence); Finland (a defence-ministry permit
    for non-EU/EEA buyers, and no Russian or Belarusian buyers).
  - Mostly barred: New Zealand (overseas buyers largely, except Australians and Singaporeans).
  - Through a bank trust: Mexico, in the coastal and border zone.
  - Canada: the federal ban on non-Canadian buyers runs to 1 Jan 2027, but rural property
    outside metro areas and vacant land are excluded.
- **Off grid:**
  - Germany's compulsory hookup to municipal water and sewer blocks it.
  - In France, a fully off-grid permit is legally grey (L111-11, unconfirmed).
  - Wales's One Planet Development is the one purpose-built route in the UK.
  - BC needs no licence for domestic groundwater.
  - Most of Europe licenses water abstraction above small domestic amounts.
- **For the app:** abroad, the most useful thing Havenland can show is "can a dwelling go here?"
  from a sourced zoning layer, and say "unknown" where there's none. Showing a summary of the law
  as fact would break rule 5. Linking to the authority's own page is fine.

## 4. Recommended order

From the research's rollout table, weighed against what's already built:

1. **Canada (BC)** and **Australia (NSW, Victoria, Queensland).** English, US-like septic and
   well rules, free building codes, parcels already in, and open zoning and minimum-lot-size
   layers (NSW, Victoria) that answer "can a dwelling go here". Next work: those zoning
   layers, state bushfire layers, metric units.
2. **France.** Parcels are in. API Carto's GPU module gives the PLU zone, easements and the RNU
   flag by point with no key, and Géorisques gives flood, clay and radon. That would make France
   the most complete country after the US.
3. **England and Wales** (parcels download-only: HM Land Registry INSPIRE polygons, which would
   need a local index like the OSM one; planning.data.gov.uk for green belt and the rest),
   **New Zealand** (parcels in; zoning per district plan).
4. Denmark, Finland, Norway, Portugal, Poland, Japan; then the Netherlands and Switzerland (great
   data, little room to build); then Spain, Italy, Germany, Czechia, Ireland, Scotland, Sweden.

Before any paid tier: re-read the Spanish Catastro licence (the research found a 2011 licence
restricting raw redistribution, while the WFS metadata reads CC BY 4.0), and Tennessee's
"not for commercial use" (ATTRIBUTIONS.md).
