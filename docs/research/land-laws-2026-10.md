# Havenland: land laws for rural homesteads, country by country

**Research date:** 2026-10-26. **Prepared for:** Havenland international-expansion planning.

> **Not legal advice.** This document is general information gathered from public sources for product planning. Laws, thresholds and fees change often, and several changed during 2025–2026. A buyer or builder must check with the competent authority, a local lawyer, notary or surveyor before acting. Nothing here should be shown in the Havenland UI as a fact unless it comes from a sourced API response with a timestamp (the project rule: never invent data).

## How to read this

- Every claim carries an inline source link. Government sites, official statute databases (Légifrance, BOE, Fedlex, gesetze-im-internet.de, legislation.gov.uk, Justice Laws, lovdata, finlex, e-Gov, ISAP/ELI and similar), and official guidance were preferred.
- **"Unconfirmed"** means the point could not be checked against a primary source in this session. **"Secondary"** marks a law-firm, news or Wikipedia source. Treat both as leads, not facts.
- The shared web-search budget ran out partway through the research. Later items were checked by fetching official URLs or calling data endpoints directly. Endpoints marked "tested live" answered on 2026-10-26.
- Some government sites blocked automated fetching (Légifrance 403, several NZ and state water pages, Diário da República rendering empty). Links to those sources point at the act or code, not a checked article.
- Prompt figures that turned out to be outdated have been corrected in the sections. Examples: Australia's ban on foreign purchases of established dwellings now runs to 30 June 2029; the Japanese registry fee is ¥330; England's NPPF was reissued on 17 Aug 2026, and its old para 84 is now policy HO11.

## Contents

1. [At a glance](#at-a-glance)
2. [Best open zoning and planning APIs](#best-open-zoning-and-planning-apis)
3. [Recommended international rollout order](#recommended-international-rollout-order)
4. Country sections:
   - Canada, Mexico
   - UK (England & Wales, Scotland), Ireland
   - France, Spain, Portugal, Italy
   - Germany, Netherlands, Switzerland, Poland, Czechia
   - Nordics (Sweden, Norway, Finland, Denmark, Åland)
   - Australia, New Zealand, Japan
   - Costa Rica, Brazil, and brief notes on Thailand, Philippines, Indonesia and Vietnam
5. [United States comparison](#united-states-short-comparison)

Each country section has the same six parts: 1. Foreign ownership · 2. Building on rural land · 3. Off-grid · 4. Zoning/plan data · 5. Building code · 6. Land registry & units.

---

## At a glance

This is a summary of the country sections below, and the sources are cited there. "Rural dwelling" rates how hard it is for an ordinary (non-farmer) buyer to get permission for a new house on rural land.

| Country | Foreign buyer of rural land | Rural dwelling for a non-farmer | Open zoning / plan data | Open cadastre |
|---|---|---|---|---|
| **Canada** | Federal ban on non-Canadians runs to 1 Jan 2027, but excludes property outside CMAs/CAs, and vacant land since 2023. Provincial farmland caps: SK 10 ac, AB 2 parcels/20 ac, MB 40 ac, PEI 5 ac; Quebec CPTAQ. BC charges a 20% foreign buyer tax in specified regions. | Generally possible. BC ALR allows one principal house up to 500 m² plus one additional dwelling. Ontario PPS 2024 allows rural lots with on-site services but not on prime farmland. | BC ALR (OGL-BC), Quebec agricultural zone (CC BY 4.0), Ontario Greenbelt (OGL-ON). Municipal zoning varies. | ParcelMap BC with PIDs (OGL-BC); Quebec Infolot viewer. Ontario parcels are restricted. |
| **Mexico** | No direct ownership in the restricted zone (100 km from borders, 50 km from coasts); a bank trust (fideicomiso) is used instead. Ejido land cannot be sold to foreigners. | Municipal licence. Rules vary. | Weak. RAN agrarian data is unconfirmed. | Weak. |
| **England & Wales** | Open. Overseas *entities* must register. 2% SDLT surcharge for non-residents buying residential property. | **Very hard.** NPPF HO11 allows isolated homes only in five exception cases; Class Q barn conversions are permitted development. Wales TAN 6 One Planet Development is the only purpose-built off-grid route. | **planning.data.gov.uk** (OGL, no key, 100+ layers, incomplete coverage). | HMLR INSPIRE polygons (OGL). Title register £7. |
| **Scotland** | Open. Land reform rules and community right to buy. | Hard. NPF4 Policy 17 lists eight supported cases. | Spatial Hub (licence unconfirmed). | RoS cadastral parcels. |
| **Ireland** | Open (Land Act s.45 consent repealed in 2005). | Hard. "Local need" policies in county development plans. | National Planning Applications (CC BY 4.0); GZT zoning (licence unconfirmed). | Tailte Éireann, paid folios. |
| **France** | Open. SAFER can pre-empt farmland. | Restricted in PLU zones A/N and under the RNU (L111-3). Permit above 20 m²; architect required above 150 m². | **API Carto GPU** (Licence Ouverte, no key): zoning, easements, RNU flag. | **Etalab cadastre** (open). |
| **Spain** | Open. Non-EU buyers need military authorisation in defence zones. | Hard. Suelo rústico rules are regional. | SIU (coarse). | Catastro INSPIRE. **The 2011 licence restricts raw redistribution.** |
| **Portugal** | Open. | Hard on RAN/REN land. Licensing changed by DL 10/2024 and DL 108/2026. | **DGT OGC API** (CC BY 4.0), with land-use classes from municipal plans and a RAN layer. | DGT cadastre (partial; BUPi). |
| **Italy** | Reciprocity rule for non-EU buyers. Farmer pre-emption (30 days). | Hard. Agricultural zone E is often limited to farmers. | Regional only. | Agenzia Entrate WMS (CC BY 4.0). |
| **Germany** | Open. Farmland sales need GrdstVG approval. | **Very hard** (§35 BauGB; mainly farms). Compulsory connection to municipal water and sewer blocks off-grid living. | XPlanung standard, but no national API. | Open ALKIS WFS in 11 of 16 Länder. |
| **Netherlands** | Open. | Hard. Agricultural zoning rarely allows new houses. | **DSO / Ruimtelijke Plannen APIs** (free key). | **PDOK BRK** (CC BY 4.0, no key, updated daily). |
| **Switzerland** | Lex Koller for non-residents. BGBB: farmland only to people who farm it. | **Very hard** outside building zones (RPG Art. 24), and a 2026 cap on building numbers there. | **geo.admin.ch + cantonal ÖREB** (free): the best "restrictions on this parcel" API found. | geo.admin.ch, EGRID. |
| **Poland** | EEA and Swiss buyers exempt from permits. Farmland: farmer-only rule except under 1 ha; plots under 0.3 ha are outside the act entirely. | Was the most open. Since 31 Aug 2026 it is much harder outside the infill areas of the new municipal plans. A house needs only a notification. | KIMP WMS; Urban Register due 30 Nov 2026. | **ULDK API**: parcel geometry is free by law. |
| **Czechia** | Open. | **Very hard.** Housing barred on undeveloped land (§122(2), Act 283/2021). | National planning geoportal (unconfirmed). | ČÚZK INSPIRE WFS (free). |
| **Sweden** | Open. Farmland permits apply in some areas. | Permit (bygglov) and an advance decision; 100 m shoreline protection. Since 2025-12-01, permit-free outbuildings up to 30/50 m². | Partial. | Lantmäteriet (terms unconfirmed). |
| **Norway** | Open. Concession needed above 35 dekar cultivated / 100 dekar total. | Hard. A dispensation is needed on LNF land; 100 m shoreline belt. | Planning register via Geonorge. | Kartverket WMS (keyless). |
| **Finland** | Non-EU/EEA buyers need a Ministry of Defence permit. Russian and Belarusian buyers banned since 2025-07-15. | A planning-need decision in rural areas; shoreline plans. | **Ryhti** (CC BY 4.0, keyless; national coverage by 2029). | MML (CC BY 4.0, free key). |
| **Denmark** | Five-year residence rule. Holiday homes effectively closed to non-residents. | Rural-zone permit (landzonetilladelse). | **Plandata.dk WFS** (free, keyless). | Datafordeler (free key). |
| **Australia** | FIRB approval for any residential land; vacant land must be built on within 4 years. Ban on buying established dwellings to 30 Jun 2029. Agricultural land threshold A$15m cumulative. State surcharges. | Possible on rural lots that meet the minimum lot size (NSW lot size map; Victoria Farming Zone permit under 40 ha by default). | **NSW ArcGIS** zoning and lot size (CC BY 4.0); **Vicmap Planning** WFS. | NSW, Victoria and Queensland cadastres open. |
| **New Zealand** | Overseas buyers banned from residential land (Australians and Singaporeans exempt). Consent needed for farmland of 5 ha or more. | District plan rules plus resource consent. RMA replaced in 2026, with the change mostly taking effect around 2029 (secondary). | No national zoning dataset. | **LINZ parcels** (CC BY 4.0). |
| **Japan** | Open. Farmland purchases need Agricultural Land Act Art. 3 permission. | Very restricted in Urbanization Control Areas; farmland conversion needs permission. | **MLIT 不動産情報ライブラリ API** (free key): zones and hazards. | MOJ cadastral map (free on G空間). |
| **Costa Rica** | Equal rights. Limits in the maritime zone (5-year residence; companies under 50% foreign-owned) and the 2 km border strip. | 40 cantons have no zoning plan. Permits via CFIA APC; SETENA environmental review. | SNIT WMS/WFS (licence to check). | SNIT / Registro Nacional. |
| **Brazil** | Lei 5.709/1971 caps (3 MEI free, 50 MEI maximum; 25% of a municipality). 150 km border strip. | Municipal rules plus the Forest Code (20–80% legal reserve, APP buffers). | No national API. CAR/SICAR. | **INCRA SIGEF** shapefiles (free). |
| **Thailand / Philippines / Indonesia / Vietnam** | **No freehold land for foreigners** (leases or use rights only). | — | — | — |

---

## Best open zoning and planning APIs

Ranked by how well they answer "what may I build on this parcel?" with a keyless or free-key API, a clear open licence, and national coverage:

1. **France, API Carto GPU and Etalab cadastre.** It gives national PLU zones, public-utility easements (SUP) and an RNU flag by point or parcel, under Licence Ouverte with no key ([data.gouv dataservice](https://www.data.gouv.fr/dataservices/api-carto-module-geoportail-de-lurbanisme-gpu); [IGNF/apicarto](https://github.com/IGNF/apicarto); [cadastre.data.gouv.fr](https://cadastre.data.gouv.fr/datasets/cadastre-etalab)). It is the closest match to Havenland's current US adapters.
2. **Switzerland, geo.admin.ch and cantonal ÖREB-Kataster.** It gives building zones, parcel number and EGRID, then a per-parcel extract of public-law restrictions. It is free and was tested live ([Bern getegrid](https://www.oereb2.apps.be.ch/getegrid/json?EN=2600000,1200000)). The data is excellent, but the law leaves almost no room to build new rural homes.
3. **Denmark, Plandata.dk WFS.** It has the national zone map (urban, rural, summer-house), local plans, rural-zone permits and connection-obligation areas, all free and keyless ([Plandata WFS](https://www.plandata.dk/webservices/introduktion-til-webservices/wfs)).
4. **Netherlands, PDOK BRK and the DSO / Ruimtelijke Plannen APIs.** The cadastre is CC BY 4.0, keyless and updated daily ([PDOK OGC API](https://api.pdok.nl/kadaster/brk-kadastrale-kaart/ogc/v1)). The plan APIs need a free key ([DSO developer portal](https://developer.omgevingswet.overheid.nl/formulieren/api-key-aanvragen-0/)).
5. **Australia (NSW and Victoria).** NSW publishes zoning and minimum lot size as ArcGIS REST services ([NSW EPI layers](https://mapprod3.environment.nsw.gov.au/arcgis/rest/services/Planning/EPI_Primary_Planning_Layers/MapServer?f=json)), and the cadastre separately ([NSW parcels](https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Land_Parcel_Property_Theme/MapServer?f=json)). Victoria publishes zone polygons ([Vicmap Planning](https://discover.data.vic.gov.au/dataset/vicmap-planning-planning-scheme-zone-polygon)) and a planning-scheme text API ([planning.vic API](https://api.app.planning.vic.gov.au/planning/v2/generate/case/ordinanceNumber/35.07)). The minimum lot size layer answers "can I put a dwelling here?" directly.
6. **Japan, MLIT 不動産情報ライブラリ API.** One service with a free key covers urbanization-control areas, use zones and about ten hazard layers ([API manual](https://www.reinfolib.mlit.go.jp/help/apiManual/); [terms](https://www.reinfolib.mlit.go.jp/help/termsOfUse/)).
7. **Finland, Ryhti.** A national plan index, CC BY 4.0 and keyless; coverage is still filling in ahead of a 2029 deadline ([Ryhti services](https://ryhti.syke.fi/en/front-page/services/)).
8. **England, planning.data.gov.uk.** Green belt, conservation areas, Article 4 directions, flood and other layers by point, under OGL with no key ([docs](https://www.planning.data.gov.uk/docs); [green-belt](https://www.planning.data.gov.uk/dataset/green-belt)). Coverage is incomplete by local authority, so an empty answer must show "unknown".
9. **Portugal, DGT OGC API.** CC BY 4.0, with cadastre, CRUS land-use classes and a RAN layer (see the Portugal section).
10. **Poland, ULDK and KIMP.** A keyless parcel lookup and a WMS of local plans ([ULDK example](https://uldk.gugik.gov.pl/?request=GetParcelByXY&xy=21.0122,52.2297,4326&result=teryt,voivodeship,county,commune,region,parcel)). Vector plan data is still years away (2032 deadline).

These have **good open parcels but no national zoning:** New Zealand (LINZ), Germany (ALKIS in 11 of 16 Länder), Czechia (ČÚZK), Italy (Agenzia Entrate WMS), Brazil (INCRA SIGEF), Canada (ParcelMap BC; Quebec), Norway (Kartverket). **Spain's Catastro** is technically excellent, but its 2011 licence restricts raw online redistribution (see the Spain section).

---

## Recommended international rollout order

This weighs (a) open cadastre and zoning data that meets Havenland's "sourced number or unknown" rule, and (b) whether an ordinary buyer, foreign or local, can realistically build an off-grid-capable homestead on rural land. Most users will probably be **residents** of each country, so (b) is about rural-building permissiveness first and foreign-buyer rules second. This ordering is a product judgement drawn from the findings above, not a legal conclusion.

| Wave | Country | Why |
|---|---|---|
| **1** | **Canada** (BC first, then Quebec, Ontario, Alberta) | Closest to the US product: English and French, the NBC is free, and septic and well regimes look like US ones. Rural property is outside the federal foreign-buyer ban. BC ALR and ParcelMap BC are open, and BC lets owners take groundwater for domestic use without a licence. Gap: municipal zoning is not centralised. |
| **1** | **Australia** (NSW, Victoria, then Queensland) | English, with a strong off-grid and rainwater culture. The NCC is free, and the minimum lot size and zone layers are open CC BY 4.0, so "can a dwelling go here" can be shown from sourced data. Foreigners can buy vacant land with FIRB approval and a 4-year build condition. |
| **2** | **France** | The best national zoning API, open cadastre, no nationality restriction and a large rural market. Off-grid fully detached from networks is legally grey (L111-11, unconfirmed), and zones A/N limit new houses. Havenland's value is showing constructibility honestly. |
| **2** | **England & Wales** | Good open data (planning.data.gov.uk, INSPIRE, EA flood maps) and no nationality bar. But new rural homes are very hard to get approved, so position the product for Class Q barn conversions, existing dwellings, and Wales One Planet Development. |
| **2** | **New Zealand** | LINZ parcels are excellent. On-site sewage likely follows AS/NZS 1547 through regional plans (unconfirmed for NZ). Overseas buyers are largely barred, so the product is for local users, and zoning must come from each district plan. |
| **3** | **Denmark, Finland, Norway** | Strong open plan or cadastre APIs. Rural building and foreign-buyer gates (landzone permits, LNF dispensation, Finland's Ministry of Defence permit) can be shown as sourced flags. Smaller markets. |
| **3** | **Portugal, Poland** | Open national data. Rural building is constrained (RAN/REN; Poland's 31 Aug 2026 change) but feasible for many small plots, and both have active foreign and expatriate homestead markets. |
| **3** | **Japan** | An excellent API and a cheap rural akiya (vacant house) market. But there is a language barrier, the Urbanization Control Area rules apply, and farmland purchases need permission. |
| **4** | **Netherlands, Switzerland** | Top-tier data, but almost no legal room for new off-grid rural homes. Better suited to a "what restrictions apply" lens than to homestead design. |
| **4** | **Spain, Italy, Germany, Czechia, Ireland, Scotland, Sweden** | Fragmented or regional zoning, licence issues (Spain), restrictive rural-building law (DE, CZ), or partly confirmed data. |
| **5** | **Costa Rica, Mexico, Brazil** | Foreign-friendly in parts (Costa Rica especially), but the zoning data is thin or municipal and the parcel data is uneven. Worth it later for the homestead and expatriate audience. |
| **Not recommended** | **Thailand, Philippines, Indonesia, Vietnam** | Foreigners cannot hold freehold land. Leases or use rights only. |

---

# Canada and Mexico

Research date: 2026-10-26. Status of the sources:
- **Confirmed** means the government or statute page itself was fetched, and its currency date is noted where it gave one.
- **Secondary** means the point comes from a law-firm or news summary.
- **Unconfirmed** means the point could not be checked against a primary source in this session.

The shared web-search budget ran out partway through this research. Later items were checked by fetching known government URLs directly. Some items are therefore marked unconfirmed and should be checked in a follow-up.

## Canada

### 1. Foreign ownership

**Federal foreign-buyer ban.** The *Prohibition on the Purchase of Residential Property by Non-Canadians Act* is S.C. 2022, c. 10, s. 235. It came into force on 1 Jan 2023.
- **Expiry:** In February 2024 the government extended the ban to **1 Jan 2027** ([Finance Canada release, 4 Feb 2024](https://www.canada.ca/en/department-finance/news/2024/02/government-announces-two-year-extension-to-ban-on-foreign-ownership-of-canadian-housing.html)). The extension was implemented through Bill C-69 ([Finance Canada transparency note](https://www.canada.ca/en/department-finance/corporate/transparency/2024/nffn-part-3.html)).
- **No further extension found as of late Oct 2026.** Secondary reporting says the Housing Minister began a formal review in Dec 2025, and that nothing had been tabled by Aug–Sep 2026 ([Global News](https://globalnews.ca/news/12100516/foreign-homebuyers-ban-expiration/), [MoneySense](https://www.moneysense.ca/spend/real-estate/what-next-for-canadas-foreign-buyer-ban/), [Lexology](https://www.lexology.com/library/detail.aspx?g=8d9a7dc7-01e1-4c39-8b28-394f118161a4)). Status: **unconfirmed**. Check Justice Laws and Finance Canada again in Dec 2026, because a last-minute extension or replacement is possible.
- **Rural land is exempt.** Under Regs SOR/2022-250 s. 3(1), property located outside a census agglomeration (CA) or census metropolitan area (CMA) is "prescribed" property, which removes it from the definition of "residential property". CMAs and CAs are defined by Statistics Canada's SGC 2021. The regulations page was current to 2026-09-30 ([Justice Laws, SOR/2022-250](https://laws-lois.justice.gc.ca/eng/regulations/SOR-2022-250/FullText.html)). Confirmed.
- **Vacant land is exempt.** The April 2023 amendment (SOR/2023-66) repealed the vacant-land rule. Non-Canadians may now buy vacant land and build on it, subject to local zoning and building codes ([Canada Gazette II, 12 Apr 2023](https://gazette.gc.ca/rp-pr/p2/2023/2023-04-12/html/sor-dors66-eng.html)). Confirmed.
- **Penalty:** a fine of up to $10,000, and a court can order the property sold (secondary: [Global News](https://globalnews.ca/news/12100516/foreign-homebuyers-ban-expiration/)).
- **App implication:** test whether the parcel lies inside a CMA or CA polygon (StatCan boundary files). This one check settles the federal question while the ban lasts.

**Provincial farmland ownership limits.** These are separate from the federal ban and do not expire with it.

| Province | Rule | Source |
|---|---|---|
| Saskatchewan | Only Canadian citizens, permanent residents, fully Canadian-owned entities and a few other listed groups may hold **more than 10 acres** of farm land. Larger holdings by anyone else need a Farm Land Security Board exemption. The Board reviews purchases after title transfer. | [SK government fact sheet](https://publications.saskatchewan.ca/api/v1/products/92552/formats/109567/download); [SK Provincial Auditor 2024 v2 ch. 11](https://auditor.sk.ca/pub/publications/public_reports/2024/Volume%202/ch-11----farm-land-security-boardregulating-foreign-ownership-of-saskatchewan-farmland.pdf) |
| Alberta | Foreign individuals and foreign-controlled corporations may own **up to 2 parcels totalling 20 acres or less** of "controlled land". Controlled land is all land except Crown land, land inside a city, town, village or summer village, and mines and minerals. Exemptions are granted by Order in Council. Citizens and permanent residents are not affected. | [alberta.ca – Foreign ownership of land](https://www.alberta.ca/foreign-ownership-land) |
| Manitoba | *Farm Lands Ownership Act*: non-Canadians are capped at **40 acres** of farm land. The Manitoba Farm Industry Board can grant exemptions, for example to someone who intends to take up residence in Manitoba. | [gov.mb.ca – Foreign ownership](https://gov.mb.ca/agriculture/land-management/foreign-ownership.html) |
| PEI | *Lands Protection Act*: a non-resident, or any corporation, needs Cabinet permission (reviewed by IRAC) for an aggregate holding **over 5 acres or over 165 ft of shore frontage**. A "resident" must be a Canadian citizen or permanent resident who has lived in PEI 365 days of the prior 24 months. Since 1 Apr 2022 the rule applies to any number of co-buyers. | [IRAC guidance](https://irac.pe.ca/?p=4845) |
| Quebec | *Act respecting the acquisition of farm land by non-residents* (A-4.1): a non-resident needs CPTAQ authorization to acquire farm land. The commonly cited trigger is **4 hectares or more** (secondary: [Gowling WLG](https://gowlingwlg.com/en/insights-resources/articles/2014/restrictions-on-foreign-ownership-of-agricultural/)). "Resident" means a citizen or permanent resident present **1,095 days in the prior 48 months**, a 2013 amendment ([2013 c. 24](https://www.publicationsduquebec.gouv.qc.ca/fileadmin/Fichiers_client/lois_et_reglements/LoisAnnuelles/fr/2013/2013C24F.PDF)). A **2025 law lets the government lower the 4-ha threshold by regulation**, extends the rule to share purchases, and raises fines ([Gazette officielle, 2025](https://www.publicationsduquebec.gouv.qc.ca/fileadmin/gazette/pdf_encrypte/lois_reglements/2025A/107408.pdf)). Whether a lower threshold is in force: **unconfirmed**. | [LégisQuébec A-4.1](https://www.legisquebec.gouv.qc.ca/en/document/cs/A-4.1) (returned 403 during research) |
| Ontario, BC, Nova Scotia | No farmland ownership cap was found for these provinces. Unconfirmed as an absence, but none of the official sources reviewed mentions one. | — |

**Provincial foreign-buyer taxes.** These are separate from the federal ban.
- **BC.** The Additional Property Transfer Tax is **20%** on foreign entities buying residential property in specified areas: Metro Vancouver, and the Capital, Fraser Valley, Central Okanagan and Nanaimo regional districts. The tax covers the rural electoral areas of those districts, so rural land there is not exempt ([gov.bc.ca APTT](https://www2.gov.bc.ca/gov/content/taxes/property-taxes/property-transfer-tax/additional-property-transfer-tax), [APTT areas](https://www2.gov.bc.ca/gov/content/taxes/property-taxes/property-transfer-tax/additional-property-transfer-tax/bc-areas)).
- **BC Speculation and Vacancy Tax.** It applies only in listed taxable areas, which are mostly urban municipalities ([SVT taxable areas](https://www2.gov.bc.ca/gov/content/taxes/speculation-vacancy-tax/how-tax-works/taxable-areas)). The foreign-owner rate rises from 2% to **3%** for declarations made in 2027 ([BC news release 2026](https://archive.news.gov.bc.ca/releases/news_releases_2024-2028/2026FIN0001-000033.htm)).
- **Ontario.** The Non-Resident Speculation Tax is **25% province-wide** (since 25 Oct 2022) on land with 1–6 single-family residences. **Agricultural land is excluded**, including a residence on land eligible for the farm property class ([ontario.ca NRST](https://www.ontario.ca/document/non-resident-speculation-tax)).
- **Nova Scotia.** The non-resident deed transfer tax is **10%** (up from 5% on 1 Apr 2025), charged on the greater of price or assessed value ([novascotia.ca](https://www.novascotia.ca/non-resident-provincial-deed-transfer-tax)). Reg. 185/2026, effective 6 Aug 2026, adds an exemption for buyers who become NS residents within one year ([NS Reg 185/2026](https://novascotia.ca/Just/regulations/regs/2026-185.pdf)).

### 2. Building on rural land

**BC – Agricultural Land Reserve (ALR)**, from the [ALC housing page](https://www.alc.gov.bc.ca/use-of-alr-land/housing-in-the-alr/), confirmed:
- Generally **one residence per parcel**. A principal residence of **500 m² or less** total floor area, with fill limited to 1,000 m², needs no ALC application.
- **One additional detached residence** is allowed without application when it meets these limits:
  - **90 m² or less** on parcels of 40 ha or less;
  - **186 m² or less** on parcels over 40 ha.
- A secondary suite is allowed only inside the principal residence.
- Anything larger, or more than one additional residence, needs a **Non-Adhering Residential Use (NARU)** application. The local government reviews it first and may decline to forward it to the ALC.
- Local zoning may be **stricter, never looser**, than the ALC rules. Building permits and health-authority septic filing still apply.
- The ALC published design guidelines for additional residences in 2025 ([PDF](https://www.alc.gov.bc.ca/app/uploads/sites/763/2025/06/Design-Requirements-for-Permitted-Additional-Residential-Structures-in-the-ALR-Guidelines.pdf)).
- Outside the ALR, the regional district or municipal zoning bylaw and building bylaw govern.
- Some rural electoral areas in BC have no building-permit regime. **Unconfirmed**; check each regional district's building bylaw.

**Ontario – Provincial Planning Statement 2024**, in effect 20 Oct 2024 ([PPS 2024 PDF](https://www.ontario.ca/files/2024-10/mmah-provincial-planning-statement-en-2024-10-23.pdf)), confirmed from the text:
- **Rural lands (s. 2.6.1c):** residential development, *including lot creation*, is permitted "where site conditions are suitable for the provision of appropriate sewage and water services". All new lots must meet the Minimum Distance Separation formulae (s. 2.6.5).
- **Prime agricultural areas, dwellings:**
  - A principal farm dwelling is permitted as an agricultural use (s. 4.3.2.4).
  - Where a dwelling is permitted, **up to 2 additional residential units** are allowed, and if two are built, at least one must be within or attached to the principal dwelling (s. 4.3.2.5).
- **Prime agricultural areas, new lots:**
  - **New residential lots are not permitted** (s. 4.3.3.3).
  - The only exception is one surplus-farm-dwelling severance per farm consolidation, and the remnant parcel must then be barred from new dwellings (s. 4.3.3.1c).
- **Unorganized territory (s. 2.7):** only resource-based recreational dwellings are permitted, and no new permanent townsites.
- **Greenbelt** (Greenbelt Act, 2005): the Greenbelt Plan's own policies also apply. Its boundary is open data (see section 4).
- **Permits:** municipalities issue building permits and enforce the Code ([ontario.ca Building Code](https://www.ontario.ca/page/ontarios-building-code)).

**Quebec – CPTAQ / LPTAA**, from the [CPTAQ page](https://www.cptaq.gouv.qc.ca/la-commission/publications/pour-les-citoyens-et-les-professionnels/conditions-construction-residence-zone-agricole), updated 25 Mar 2026, confirmed. In the permanent agricultural zone, a house may be built **only in specific cases**:
1. on a vacant property of **100 ha or more**, using up to **5,000 m²**, by declaration;
2. by a farm producer on the lot of their main farm operation (art. 40), by declaration;
3. under a confirmed acquired right (*droit acquis*), by declaration;
4. inside an *îlot déstructuré* covered by an MRC collective decision (art. 59), where the municipal permit is enough.

In these cases the municipality issues the permit after the CPTAQ compliance notice. **Every other case is prohibited unless the CPTAQ authorizes it.** A second dwelling on an acquired-right lot needs authorization under art. 101.2 (Bill 86, 2024–25).

**Nova Scotia.** Municipal land-use bylaws and building permits apply. No provincial farmland-reserve regime comparable to the ALR or CPTAQ was found. **Unconfirmed.**

**Alberta.** Municipal land-use bylaws (counties and municipal districts) govern rural residences. Alberta has no agricultural land reserve. **Unconfirmed** in this session.

### 3. Off-grid

- **Legality.** No province reviewed requires a dwelling to connect to the grid. The PPS 2024 conditions rural residential lots on suitable *on-site* sewage and water servicing, which implies private services are normal. A province-wide rule stating that grid connection is not required was not found: **unconfirmed**. Some municipalities require a connection where a service is available (**unconfirmed**). Electrical work, including solar and battery systems, falls under the Canadian Electrical Code and provincial electrical permits. Not fetched: **unconfirmed**.
- **BC wells.** *Water Sustainability Act* s. 6(4) lets a person **divert groundwater for a domestic purpose without a licence**, unless regulations designate otherwise for an aquifer (ss. 135(6), 136). Non-domestic groundwater use needs a licence ([WSA on BC Laws](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/14015), current to 20 Oct 2026). Surface-water diversion, even for domestic use, generally needs a licence (s. 6(1)). Wells must be built by a registered well driller under the Groundwater Protection Regulation: **unconfirmed**, not fetched.
- **Ontario wells.** R.R.O. 1990, Reg. 903 ([e-Laws](https://www.ontario.ca/laws/regulation/900903)): wells are built by **licensed well contractors using licensed well technicians**. The contractor must give the owner a well record within 14 days and file it with the ministry within 30 days ([ontario.ca – Wells on your property](https://www.ontario.ca/page/wells-your-property), updated 16 Oct 2026). An owner-build exemption is **unconfirmed**. Domestic water-taking below the Permit-to-Take-Water threshold (50,000 L/day under the OWRA) needs no permit: **unconfirmed**, not fetched.
- **Quebec wells.** The *Règlement sur le prélèvement des eaux et leur protection* (Q-2, r. 35.2, 2014) governs well construction and setbacks ([Environnement Québec](https://www.environnement.gouv.qc.ca/eau/prelevements/index.htm)). The thresholds below which a withdrawal needs no ministerial authorization are **unconfirmed**, and so is the requirement for a municipal well permit.
- **Rainwater harvesting.** No provincial prohibition was found. In BC, rooftop rain is not "stream" water under the WSA, so it is likely licence-free: **unconfirmed**. Potable use is a plumbing-code and health issue.
- **BC on-site sewage.** *Sewerage System Regulation* (B.C. Reg. 326/2004), current to 20 Oct 2026 ([BC Laws](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/326_2004)):
  - Covers systems with design daily flow **under 22,700 L/day**.
  - Must be planned and installed by an **authorized person**, meaning a Registered Onsite Wastewater Practitioner (ROWP) registered with ASTTBC, or a professional. An owner may do the work only under that person's supervision.
  - Plans are **filed with the regional health authority** before construction, and a letter of certification within 30 days of completion.
  - Treatment types: Type 1 (septic tank only), Type 2 (under 45 mg/L TSS and BOD5), Type 3 (under 10 mg/L).
  - Holding tanks need a permit ($400 fee).
- **Ontario on-site sewage.** The Building Code (2024 edition) Part 8 regulates on-site sewage systems, and the permit is issued by the municipality or a delegated health unit or conservation authority. Systems over 10,000 L/day go to MECP under the OWRA. **Unconfirmed**: e-Laws would not render, and the ontario.ca septic page ([link](https://www.ontario.ca/page/septic-systems)) refers questions to MMAH.
- **Quebec on-site sewage.** Q-2, r. 22 (*Règlement sur l'évacuation et le traitement des eaux usées des résidences isolées*), with the municipality issuing the permit. **Unconfirmed**; the page was not retrieved.
- **Nova Scotia on-site sewage.** NS Environment administers the On-site Sewage Disposal Systems Regulations and Standard, with qualified persons and installers ([NS wastewater](https://novascotia.ca/nse/wastewater/)). The approval mechanics are **unconfirmed**.
- **Minimum dwelling size.** No provincial minimum was found. Minimums are set by municipal zoning bylaws, and NBC/OBC Part 9 sets minimum room sizes. **Unconfirmed**; check each municipal bylaw.

### 4. Zoning/plan data

| Dataset | Publisher / licence | Access | Notes |
|---|---|---|---|
| **ALR polygons** | ALC; **Open Government Licence – BC** | WMS `https://openmaps.gov.bc.ca/geo/pub/WHSE_LEGAL_ADMIN_BOUNDARIES.OATS_ALR_POLYS/ows` plus KML and SHP ([Open Canada record](https://open.canada.ca/data/en/dataset/92e17599-ac8a-47c8-877c-107768cb373c), modified 2026-08-12) | Updated quarterly (end of Jan, Apr, Jul, Oct). Aligned to ParcelMap BC. The ALC says it is for reference only; the official boundary is the PDF mapsheets ([ALC maps](https://alc.gov.bc.ca/alr-maps)). The BCGW WFS (`openmaps.gov.bc.ca/geo/pub/wfs`) probably serves it too: **unconfirmed**. |
| **ParcelMap BC parcel fabric** | LTSA / BC; **OGL-BC** | WMS `https://openmaps.gov.bc.ca/geo/pub/WHSE_CADASTRE.PMBC_PARCEL_FABRIC_POLY_SVW/ows`, FGDB ([catalogue API](https://catalogue.data.gov.bc.ca/api/3/action/package_show?id=parcelmap-bc-parcel-fabric)) | Over 2 million parcels with **PID**, refreshed weekly. Shows owner *type* only, no names. Not legally authoritative. |
| **Ontario Greenbelt boundary**, plus specialty crop areas, hamlets, towns and river valley connections | MMAH; **OGL-Ontario** | Ontario GeoHub, e.g. [greenbelt-outer-boundary](https://geohub.lio.gov.on.ca/datasets/greenbelt-outer-boundary) | Listed on [data.ontario.ca](https://data.ontario.ca/api/3/action/package_search?q=Greenbelt). Municipal official plans and zoning are per-municipality; no provincial roll-up was found. |
| **Ontario land parcels** (Ontario Parcel, with ARN and PIN) | **Restricted, commercially licensed** (licence "other-closed") | Not open ([data.ontario.ca](https://data.ontario.ca/api/3/action/package_search?q=parcel)) | Open alternatives: "Lot fabric improved", "Geographic Township Improved", and Crown land layers, all OGL-ON. |
| **Quebec agricultural zone** ("Zone agricole transposée au Cadastre du Québec") | CPTAQ; **CC-BY 4.0** on Données Québec | SHP plus a WMS (connection guide PDF) ([CPTAQ downloads](https://www.cptaq.gouv.qc.ca/cartographie/consulter-la-cartographie-numerique-demeter/telecharger-la-cartographie-numerique)) | CPTAQ decisions and inclusion/exclusion layers are also CC-BY 4.0 ([Données Québec search](https://www.donneesquebec.ca/recherche/api/3/action/package_search?q=zone%20agricole%20CPTAQ)). |
| **CMA/CA boundaries** (for the federal-ban test) | Statistics Canada | Boundary files, SGC 2021 | Download URL not fetched: **unconfirmed**. |

Municipal zoning in Canada is published by each municipality, regional district or MRC. No national or provincial zoning API was found.

### 5. Building code

- **National Building Code of Canada.**
  - The **2020** edition is a **free PDF** from the NRC Publications Archive; print copies cost $80–100 ([NRC NBC 2020](https://nrc.canada.ca/en/certifications-evaluations-standards/codes-canada/codes-canada-publications/national-building-code-canada-2020)).
  - An **NBC 2025** edition exists (2 volumes) and is also free in electronic form ([NRC NBC 2025](https://nrc.canada.ca/en/certifications-evaluations-standards/codes-canada/codes-canada-publications/national-building-code-canada-2025), page modified 2025-12-22).
  - Provinces adopt the code on their own schedules.
- **BC Building Code 2024.**
  - In effect for permits applied for after **8 Mar 2024**.
  - The government site offers a PDF, but reproducing it requires permission.
  - It does **not** apply in the City of Vancouver, which has its own bylaw ([gov.bc.ca 2024 BC codes](https://www2.gov.bc.ca/gov/content/industry/construction-industry/building-codes-standards/bc-codes/2024-bc-codes)).
- **Ontario Building Code (2024 edition).**
  - Free HTML compendium on ontario.ca; PDF from Publications Ontario, with updates current to 16 Jan 2025.
  - Enforced by municipal building officials ([ontario.ca](https://www.ontario.ca/page/ontarios-building-code)).
  - The regulation number (O. Reg. 163/24) and its effective date of 1 Jan 2025 are **unconfirmed**, because e-Laws did not render.
- **Quebec.** The *Code de construction du Québec*, Chapter I (Building), is administered by the RBQ and based on a modified NBC. Single-family houses are reportedly exempt from Chapter I and left to municipal bylaws. **Unconfirmed**; the RBQ page was not reachable.
- **Nova Scotia and Alberta** adopt the NBC with provincial amendments. The editions in force are **unconfirmed**.

### 6. Land registry & units

- **Units.** Canada is metric: the ALR uses m² and ha. Agricultural land is still commonly described in acres, and SK, AB and MB state their ownership caps in acres.
- **BC.**
  - Parcels carry a 9-digit **PID**, which is in the open ParcelMap BC data.
  - **Title is not free**: an LTSA title search costs **$11.06**, plus $3.55 per transaction through an account. Document or plan images cost **$17.78**, and a State of Title Certificate $16.76. Fees effective **1 Apr 2026** ([LTSA fees](https://ltsa.ca/fees/)).
  - The ALC's ALR Property and Map Finder searches by PID ([ALC](https://alc.gov.bc.ca/alr-maps)).
- **Ontario.**
  - Parcels carry a **PIN** in the land registry, which Teranet runs as ServiceOntario's partner.
  - The parcel data is **restricted and commercially licensed** ([data.ontario.ca](https://data.ontario.ca/api/3/action/package_search?q=parcel)).
  - OnLand searches are paid. Fee amounts are **unconfirmed**.
- **Quebec.**
  - The **Cadastre du Québec** gives every private property a lot number of 1,000,000 or above.
  - **Infolot** is free for lot shape, position and lot-number search. Dimensions, area and vector extracts are paid ([Infolot](https://appli.foncier.gouv.qc.ca/infolot/)).
  - The Registre foncier (title and deeds) is online. Its fees are **unconfirmed** ([Registre foncier](https://www.registrefoncier.gouv.qc.ca/Sirf/)).
  - No province-wide open cadastre was found on Données Québec. The CPTAQ agricultural-zone layer is cut to the cadastre.
- **Nova Scotia** uses a PID and the Property Online registry, which is paid. **Unconfirmed.**
- **Alberta** land titles (SPIN2) and **Saskatchewan** land titles (ISC) are paid. **Unconfirmed.**

## Mexico

### 1. Foreign ownership

- **Constitution art. 27, fraction I.**
  - Only Mexicans and Mexican companies may acquire ownership of land and water.
  - The State may grant the same right to foreigners who agree before the Foreign Ministry (SRE) to be treated as nationals for that property and not to invoke their own governments' protection (the **Calvo clause**). Breaking that agreement forfeits the property.
  - "In a strip of **100 km along the borders and 50 km along the beaches**, foreigners may under no circumstances acquire direct ownership of lands and waters."
  - Source: [CPEUM PDF](https://www.diputados.gob.mx/LeyesBiblio/pdf/CPEUM.pdf), last reform DOF 07-10-2026. Confirmed.
- **Foreign Investment Law (LIE)**, last reform DOF 27-05-2024 ([LIE PDF](https://www.diputados.gob.mx/LeyesBiblio/pdf/LIE.pdf)). Confirmed from the text:
  - **Art. 2-VI** defines the *zona restringida*: the 100 km and 50 km strips.
  - **Art. 10:** Mexican companies with foreign partners may own restricted-zone land outright for **non-residential** use, giving SRE notice within 60 business days. Residential use must go through a trust.
  - **Art. 10 A:** outside the zone, a foreigner signs the Calvo-clause agreement with the SRE and obtains a permit. If the municipality lies wholly outside the zone, the permit is **deemed granted unless the SRE publishes a refusal in the DOF within 5 business days**. If the municipality is partly inside the zone, the SRE has 30 business days to decide. INEGI publishes the list of affected municipalities.
  - **Arts. 11–13 (fideicomiso):** for a foreigner to use restricted-zone residential property, a bank trustee needs an SRE permit to hold the property in trust for them. The trust gives use and enjoyment rights, not real rights, for **up to 50 years, renewable on request**.
- **Ejido and communal land (*propiedad social*)**, under the Ley Agraria, last reform DOF 14-11-2025 ([LAgra PDF](https://www.diputados.gob.mx/LeyesBiblio/pdf/LAgra.pdf)). Confirmed from the text:
  - Parcel rights can be sold **only to other ejidatarios or *avecindados*** of the same community (art. 80).
  - *Avecindados* must be **Mexicans** who are of age and have lived on the ejido's land at least one year (art. 13). In practice a foreigner cannot buy ejido parcel rights.
  - Only after the assembly approves *dominio pleno* (art. 81) and the parcel is deregistered from the RAN and titled in the Registro Público de la Propiedad (art. 82) does the land become private land. From then on, the general foreigner rules above apply.
- **App implication:**
  - Flag whether the parcel is in the restricted zone (a distance-to-border or distance-to-coast test, or the INEGI municipality list).
  - Flag whether it is *propiedad social*, using RAN núcleo agrario perimeters.

### 2. Building on rural land

- Municipalities have constitutional power to formulate and administer **zoning and municipal urban development plans**, to authorize land use, and to **issue construction licences and permits** (CPEUM art. 115-V a, d, f; [CPEUM](https://www.diputados.gob.mx/LeyesBiblio/pdf/CPEUM.pdf)). Confirmed.
- So a *licencia de construcción* comes from the municipality, usually after a land-use certificate (*constancia de uso de suelo* / *factibilidad*). The procedure differs by state urban development law and municipal regulation. The details are **unconfirmed**.
- Building on ejido land generally needs the assembly's consent, or a *dominio pleno* conversion first. Building on common-use land (*tierras de uso común*) is restricted. The specifics are **unconfirmed** beyond Ley Agraria arts. 80–83.

### 3. Off-grid

- **Water.** *Ley de Aguas Nacionales*, last reform DOF **11-12-2025**. The same decree issued a new **Ley General de Aguas** ([LAN reform index](https://www.diputados.gob.mx/LeyesBiblio/ref/lan.htm), [LAN PDF](https://www.diputados.gob.mx/LeyesBiblio/pdf/LAN.pdf)). Confirmed from the text:
  - **Art. 17:** using national surface water **by manual means for domestic use** is free, without diverting the channel or degrading flow or quality.
  - **Art. 18:** groundwater may be **freely extracted** by artificial works, **except** where the Executive has declared a *zona reglamentada*, *veda* (closure) or reserve, or has suspended free extraction by general agreement.
  - Many aquifers are under veda or suspension. Which aquifers is **unconfirmed** here; check CONAGUA's aquifer availability and veda layers.
  - Outside those exceptions, a concession or title (CONAGUA) is needed. The domestic-use carve-outs under the new LGA are **unconfirmed**.
- **Rainwater.** **LAN art. 82 BIS** (added 11-12-2025): the water authority **promotes rainwater harvesting for personal, domestic and family agricultural use**, under the terms of the Ley General de Aguas. Harvesting for **other uses needs authorization**. Confirmed.
- **Septic.** **NOM-006-CONAGUA-1997** (prefabricated septic tanks: specifications and test methods) is the federal standard. Its DOF text and whether it is still in force are **unconfirmed** in this session. Municipal regulations govern installation.
- **Grid.** No requirement to connect was found. Interconnecting distributed generation with CFE has its own rules. **Unconfirmed.**
- **Minimum dwelling size** is set by municipal construction regulations. **Unconfirmed.**

### 4. Zoning/plan data

- **Municipal development and zoning plans** (*Programas/Planes Municipales de Desarrollo Urbano*) are published in state official gazettes and on municipal sites. There is no national API. The legal basis is CPEUM art. 115-V(a).
- **RAN (Registro Agrario Nacional).** RAN publishes perimeters of certified *núcleos agrarios*, PHINA (Padrón e Historial de Núcleos Agrarios), and a "datos abiertos de la propiedad social" programme ([gob.mx/ran](https://www.gob.mx/ran), [PHINA](https://phina.ran.gob.mx/)). Both returned 403 or 404 during research, so the exact download URLs, formats and licence are **unconfirmed**. Historically RAN offered shapefiles by state on gob.mx and datos.gob.mx. **Treat this as the key layer to verify.**
- **INEGI.** The Marco Geoestadístico (state, municipality and locality boundaries) and the INEGI list of municipalities in the restricted zone (LIE art. 10 A) are relevant ([INEGI MG](https://www.inegi.org.mx/temas/mg/)). The page content was not retrievable, so the licence (INEGI "Términos de libre uso") is **unconfirmed**.

### 5. Building code

- Mexico has **no national building code**. Construction regulations (*Reglamentos de Construcción*) are municipal or state; for example, Mexico City has its own Reglamento de Construcciones with Normas Técnicas Complementarias. Municipalities issue the licences (CPEUM art. 115-V-f).
- **NOMs** (federal official standards) cover specific products and systems, such as CONAGUA water and sewage NOMs and NOM-020-ENER for residential building envelopes. Whether NOMs are freely available: they are published in the DOF and so are generally free to read. **Unconfirmed** per standard.

### 6. Land registry & units

- **Units.** Metric: m² and hectares (ha).
- **Private land.** Each state has a **Registro Público de la Propiedad**. Municipal or state **catastro** offices assign a **clave catastral**. Access and fees vary by state, and online title is generally paid or in person. **Unconfirmed.**
- **Social property.** Rights are recorded in the **RAN**, which issues *certificados parcelarios* and *certificados de uso común* (Ley Agraria art. 80). Once *dominio pleno* is adopted, the title moves to the Registro Público (art. 82).


**Follow-ups worth a search when the budget resets:**
- Federal ban status after 1 Jan 2027.
- Whether Quebec has lowered the 4-ha threshold.
- RAN datos abiertos URL and licence.
- Ontario O. Reg. 163/24 Part 8.
- Quebec Q-2 r.22.
- NOM-006-CONAGUA status.
- ICC adoption map URL.
- NCSL rainwater page.

---

# UK (England & Wales, Scotland) and Ireland

Research date: 26 October 2026. Sources are official where possible. Items marked **unconfirmed** could not be checked against a primary source this session; the shared web-search budget ran out partway through, and those gaps are listed at the end.

**Big change since the brief was written:** England has a **new NPPF dated 17 August 2026** (updated 29 Sep 2026). It replaces the December 2024 version and uses coded policies (HO1–13, GB1–8, …) instead of numbered paragraphs. The old "para 84" is now **policy HO11** ([NPPF collection page](https://www.gov.uk/government/publications/national-planning-policy-framework--2); [NPPF guidance index](https://www.gov.uk/guidance/national-planning-policy-framework)).

---

## England & Wales

### 1. Foreign ownership

- **No nationality restriction on buying land** in England or Wales. None of the sources reviewed mention one (a negative finding; no single statute was found that says so outright).
- **Register of Overseas Entities** (Economic Crime (Transparency and Enforcement) Act 2022, run by Companies House):
  - Applies to *legal entities* governed by non-UK law, not to individuals, before they buy, sell or transfer UK land.
  - Retrospective scope: land bought in England & Wales on or after 1 Jan 1999 (Scotland: 8 Dec 2014; NI: 5 Sep 2022).
  - An annual update statement is required.
  - Guidance last updated 1 Feb 2026 ([gov.uk: Register an overseas entity](https://www.gov.uk/guidance/register-an-overseas-entity)).
  - An entity that has not registered cannot buy, sell, lease or charge UK land ([HMLR blog](https://hmlandregistry.blog.gov.uk/2022/04/29/progress-on-the-register-of-overseas-entities/)).
- **SDLT 2% non-resident surcharge** (England and Northern Ireland only):
  - Applies to transactions with an effective date on or after 1 April 2021 (FA 2003 s.75ZA, Sch 9A).
  - Added to every residential band.
  - Does **not** apply to non-residential or mixed transactions ([HMRC SDLTM09850A](https://www.gov.uk/hmrc-internal-manuals/stamp-duty-land-tax-manual/sdltm09850a); [worked example SDLTM09870](https://gov.uk/hmrc-internal-manuals/stamp-duty-land-tax-manual/sdltm09870)).
  - Bare agricultural land is not residential, so it would likely fall outside the surcharge, but HMRC's page does not say so explicitly (**unconfirmed**).
- **Wales** uses Land Transaction Tax (LTT), not SDLT. Whether LTT has a non-resident surcharge is **unconfirmed**; I believe it has none.

### 2. Building on rural land

**Legal framework.** Building a new dwelling needs planning permission under the Town and Country Planning Act 1990, decided against the local plan and the NPPF (England) or Planning Policy Wales (Wales).

**England – NPPF 2026, policy HO11 "Isolated homes in the countryside"** ([NPPF ch. 6](https://www.gov.uk/guidance/national-planning-policy-framework-chapter-6-delivering-a-sufficient-supply-of-homes-ho1-13)). An isolated home is supported only if one of these applies:

- (a) "an essential need for a rural worker, including those taking majority control of a farm business"
- (b) enabling development to secure heritage assets
- (c) reuse of a redundant or disused building that enhances its setting
- (d) subdivision of an existing residential building
- (e) exceptional design that is "truly outstanding" and would "significantly enhance its immediate setting"

The design route is a very high bar in practice ([East Suffolk "exception houses"](https://www.eastsuffolk.gov.uk/planning/design-heritage-ecology-trees-landscape-and-rights-of-way/exception-houses-paragraph-84-of-the-nppf)).

Related policies in the same chapter:
- **HO10 rural exception sites:** affordable housing for local need; must adjoin or be well related to a settlement; no larger than 1 ha or 5% of the settlement.
- **HO5(1)(c)(iii):** local plans should identify self- and custom-build plots.

**England – Green Belt** ([NPPF ch. 13](https://www.gov.uk/guidance/national-planning-policy-framework-chapter-13-protecting-green-belt-land-gb1-8)):
- GB6: development is "inappropriate unless it falls within one of the categories in policy GB7".
- GB7 exceptions:
  - (a) agriculture, horticulture and forestry buildings
  - (b) a replacement building "not materially larger"
  - (c) limited infilling in villages
  - (g) **grey belt** land, subject to need, sustainability and the "Golden Rules" (GB8)
- Grey belt is identified through the Annex E assessment.

**England – Class Q permitted development** (agricultural building to dwelling; [SI 2024/579 art. 3](https://www.legislation.gov.uk/uksi/2024/579/article/3/made), in force 21 May 2024):
- Up to **10 dwellings**, each no more than **150 m²**, and no more than **1,000 m²** in total per agricultural unit.
- Former agricultural buildings now qualify; the reference date is 24 Jul 2023.
- A single-storey rear extension of up to 4 m is allowed.
- Prior approval is needed (transport, noise, contamination, flooding, siting/design, light), and work must be finished within 3 years.
- Excluded:
  - "article 2(3) land", which under GPDO 2015 is conservation areas, National Parks, National Landscapes/AONBs, the Broads and World Heritage Sites (the definition was not re-verified this session)
  - SSSIs, scheduled monuments and listed buildings
  - buildings that cannot meet the Nationally Described Space Standard
  - sites with no suitable highway access

**England – Class E outbuildings** (GPDO 2015 Sch 2 Pt 1): these apply only within the curtilage of an *existing* dwellinghouse and cannot create a dwelling (general reading of the GPDO; **unconfirmed** this session).

**Caravans / mobile homes:**
- Living in a caravan is normally a material change of use that needs planning permission. That is my general reading; it is **unconfirmed** this session.
- Separately, a **site licence** is needed under the Caravan Sites and Control of Development Act 1960 ([legislation.gov.uk](https://www.legislation.gov.uk/ukpga/Eliz2/8-9/62/contents)). Schedule 1 exemptions include:
  - 1 caravan for up to 2 nights at a time and up to 28 days a year
  - up to 3 caravans on 5+ acres for up to 28 days
  - caravans for agricultural or forestry workers and building sites
  
  Summary from [Shropshire Council](https://shropshire.gov.uk/licensing/apply-for-a-licence-or-permit/caravan-site-licence); check the Schedule 1 wording before relying on it.
- Temporary rural-worker caravans (often 3 years) are a common council practice (**unconfirmed**).

**Wales – Planning Policy Wales + TAN 6 One Planet Development (OPD)**
([TAN 6, July 2010](https://www.gov.wales/sites/default/files/publications/2018-09/tan6-sustainable-rural-communities.pdf); [OPD Practice Guidance, Oct 2012](https://www.gov.wales/sites/default/files/publications/2019-06/planning-permission-one-planet-developments-in-open-countryside.pdf); [gov.wales OPD page](https://www.gov.wales/one-planet-development-practice-guidance)).

OPD is the only UK policy route built for off-grid, land-based homesteads. What it requires:
- **Ecological footprint:** 2.4 global hectares per person or less at the start, with a clear path to 1.88 gha.
- **Land-based needs within 5 years of habitation:** the site must meet occupants' minimum food and income needs.
- **Food:** "at least 65% of basic food needs". That can be either 65% grown or reared on site, or a minimum of 30% grown on site plus 35% bought or bartered with income from site produce (Practice Guidance paras 3.24–3.25).
- **Energy, waste, water:** the site should produce *all* the energy residents need and assimilate its own waste, and "the majority of water needs should also be met from the site".
- **Zero-carbon** buildings.
- **Sole residence:** the site must be the occupants' only home.
- **Paperwork:** a management plan by a competent person, tied to a s.106 agreement or condition; an **annual monitoring report**; an Ecological Footprint Analysis re-run in year 3; and a new management plan every 5 years.

The policy may be under review: the One Planet Council published a review in 2023 ([gov.wales ATISN](https://www.gov.wales/sites/default/files/publications/2023-07/atisn18606.pdf)). Any 2025–26 outcome is **unconfirmed**.

**Minimum dwelling size:**
- Nationally Described Space Standard (Mar 2015, amended 19 May 2016): 1-bed 1-person single-storey = **39 m²**, or **37 m²** with a shower room instead of a bathroom ([gov.uk NDSS](https://www.gov.uk/government/publications/technical-housing-standards-nationally-described-space-standard); table reproduced by [Portsmouth CC](https://democracy.portsmouth.gov.uk/documents/s8991/Annex%201%20-%20The%20nationally%20described%20space%20standard.pdf)).
- It is a planning standard, "not a building regulation". It applies through local plan policy, and Class Q makes it mandatory.
- Wales has its own standards; **unconfirmed**.

### 3. Off-grid

**Grid connection:** no general legal duty to connect to mains electricity, gas or water was found (**unconfirmed**; no source checked). Building Regulations (Part L energy, Part G water, Part H drainage) still apply in full.

**Water abstraction (England):**
- No Environment Agency licence is needed for "abstractions of 20 cubic metres or less a day, provided your abstraction is part of a single operation".
- Several abstraction points from the same source are combined toward the 20 m³ ([gov.uk, updated 2 Jul 2026](https://www.gov.uk/guidance/check-if-you-need-a-licence-to-abstract-water)).
- In Wales, Natural Resources Wales handles licensing; its threshold is **unconfirmed**.

**Private water supply (England)** – Private Water Supplies (England) Regulations 2016, [SI 2016/618](https://www.legislation.gov.uk/uksi/2016/618/made), reg. 6:
- For a **single dwelling** not used commercially or publicly, the council's duty to risk-assess applies only if the owner or occupier asks. Councils charge for this work ([Arun DC](https://www.arun.gov.uk/private-water-supplies)).
- Letting the house can make it "commercial" ([Bath & NE Somerset](https://www.bathnes.gov.uk/private-water-supplies)).

**Rainwater harvesting:** the brief cites BS EN 16941-1 as the standard (it replaced BS 8515 in the UK). Not checked this session (**unconfirmed**).

**Septic / small sewage (England) – General Binding Rules:**
- **Discharge to ground** ([gov.uk, updated 23 Jul 2026](https://www.gov.uk/guidance/general-binding-rules-small-sewage-discharge-to-the-ground)):
  - Volume: no more than **2 m³/day**.
  - Equipment: tank or plant to BS EN 12566, drainage field to BS 6297:2007.
  - Permit needed in **SPZ1**. Land within 50 m of a private drinking-water supply counts as SPZ1.
  - Not allowed in ancient woodland or within 50 m of SAC/SPA/Ramsar/SSSI sites.
  - Not allowed if a public foul sewer is within **30 m** of the property boundary.
  - New discharges from 2 Oct 2023 must not sit within 50 m of another exempt discharge.
  - Annual desludge.
- **Discharge to surface water** ([gov.uk, updated 2 Oct 2023](https://www.gov.uk/guidance/general-binding-rules-small-sewage-discharge-to-a-surface-water)):
  - Volume: no more than **5 m³/day**.
  - Must be a **sewage treatment plant**, not a septic tank.
  - An existing septic tank that discharges to a watercourse must be upgraded "as soon as possible", usually within 12 months. The old 1 Jan 2020 date now appears only as a sale-related note.
- **Building Regulations Part H** (H1 foul drainage, H2 wastewater treatment systems and cesspools, H3 rainwater): [Approved Document H](https://www.gov.uk/government/publications/drainage-and-waste-disposal-approved-document-h).

### 4. Zoning / plan data

**[planning.data.gov.uk](https://www.planning.data.gov.uk/docs)** (MHCLG, beta) is the best open source:
- **Licence:** OGL v3.0. No API key.
- **Endpoints:** `GET /entity.json|geojson`, filtered by `latitude`/`longitude`, WKT `geometry`, `dataset` (repeatable), or `q` (postcode or UPRN).
- **Example:** `https://www.planning.data.gov.uk/entity.json?latitude=..&longitude=..&dataset=green-belt&dataset=conservation-area`
- **Bulk downloads:** CSV, JSON, GeoJSON, Parquet.
- **Datasets** ([list](https://www.planning.data.gov.uk/dataset/)): green belt, conservation area, Article 4 direction area, national park, AONB, SSSI, flood risk zone, ancient woodland, listed building, TPO, local plan boundary, brownfield, **agricultural land classification**.
- **Caveat:** the site warns that data "may be incomplete and does not yet cover all of England". An empty result does not mean there is no constraint, so Havenland should show "unknown", not "none".
- **Example dataset:** green belt has 181 entities from MHCLG annual returns, with attribution "Contains OS data © Crown copyright" ([dataset page](https://www.planning.data.gov.uk/dataset/green-belt)).

Other sources:
- **Natural England Open Data Geoportal:** SSSI, National Landscapes and similar layers. Natural England publishes under OGL "where possible"; check each dataset's licence ([gov.uk guidance](https://gov.uk/how-to-access-natural-englands-maps-and-data)).
- **Environment Agency Flood Map for Planning** (Flood Zones 2/3, plus surface-water layers added in 2025–26):
  - Open data on the Defra Data Services Platform and [environment.data.gov.uk](https://environment.data.gov.uk/).
  - WMS/WFS and geodatabase downloads ([data.gov.uk record](https://www.data.gov.uk/dataset/dfd734fb-cc68-4229-b60d-8c0280398052/flood-map-for-planning-surface-water-spatial-planning-extents-present-day)).
  - Licence is OGL, per mirrored metadata.
  - Exact API endpoints **unconfirmed**.
- **Wales: [DataMapWales](https://datamap.gov.wales/):** OGL layers including the NRW **Flood Map for Planning**. The Development Advice Map was archived for proposals validated from 31 Mar 2025, which are assessed under revised TAN 15 ([DataMapWales metadata](https://datamap.gov.wales/layergroups/geonode:nrw_development_advice_map/metadata_detail)).

### 5. Building code

- **England:** Building Regulations 2010 with the **Approved Documents**, free on gov.uk ([collection](https://www.gov.uk/government/collections/approved-documents); a merged PDF is available).
  - Approval comes from local authority building control or a registered building control approver.
  - Approval is required for new septic and treatment systems (GBR page above).
  - Future Homes Standard timing is **unconfirmed** this session.
- **Wales:** separate Welsh Approved Documents ([gov.wales](https://www.gov.wales/building-regulations-approved-documents)).
  - Current editions include Part L and Part F (7 Apr 2026, taking effect **4 Mar 2027** per the [AD L vol 1 2026 PDF](https://www.gov.wales/sites/default/files/publications/2026-04/building-regulations-approved-document-l-vol-1-2026.pdf)), Part H (3 Apr 2017) and Part B (19 Jun 2025).
  - Devolution date (31 Dec 2011): **unconfirmed**.

### 6. Land registry & units

- **HM Land Registry:** title register online copy **£7**, title plan **£7**, official copies £11 ([gov.uk](https://www.gov.uk/get-information-about-property-and-land/search-the-register)). The fee rose from £3 on 9 Dec 2024 ([gov.uk fee changes](https://gov.uk/guidance/changes-to-fees-for-hm-land-registrys-information-services)).
  - Title plans show **general boundaries** only.
  - Parcel ID = **title number**.
  - Some rural land is still unregistered. HMLR holds "most property or land sold … since 1993"; the share of rural land that is unregistered is **unconfirmed**.
- **INSPIRE Index Polygons:** freehold registered title extents, free, **OGL** since 1 Jul 2020, monthly GML by local authority ([HMLR Use land and property data](https://use-land-property-data.service.gov.uk/); OGL history: [Owen Boswarva](https://www.owenboswarva.com/blog/post-gc4.htm)).
  - The polygons carry an **INSPIRE ID**, not the title number. Linking the two costs the £7 register.
  - Reuse needs HMLR attribution plus the OS notice; OS-derived geometry has extra terms ([OSM talk-gb thread](https://lists.openstreetmap.org/pipermail/talk-gb/2020-May/024562.html)).
- **UPRN** is the national address/property ID; planning.data.gov.uk can be queried by UPRN (docs above).
- **Units:** hectares in official use, acres in common use (1 ha = 2.471 acres).

---

## Scotland

### 1. Foreign ownership

- **No nationality restriction** on buying land was found in any source reviewed.
- **Register of Overseas Entities** applies UK-wide; for Scotland it covers land bought on or after 8 Dec 2014 ([gov.uk](https://www.gov.uk/guidance/register-an-overseas-entity)).
- **Register of Persons Holding a Controlled Interest in Land (RCI):** created under the Land Reform (Scotland) Act 2016 by [SSI 2021/85](https://www.legislation.gov.uk/ssi/2021/85/contents). It makes people who control landowners (e.g. trusts, partnerships, overseas entities) disclose themselves. Commencement date **unconfirmed** (I believe 1 Apr 2022).
- **Land Reform (Scotland) Act 2025** (Royal Assent Dec 2025; most provisions not yet in force):
  - Targets **large land holdings over 1,000 ha**.
  - Adds **pre-notification of sale** to communities, possible **lotting** decisions, land management plans, and fines of up to £40,000.
  - Consultations are expected through 2026–27, with commencement pending ([Brodies, implementation update](https://brodies.com/insights/rural-business-and-natural-capital/update-on-implementation-of-the-land-reform-scotland-act-2025/); [Burges Salmon](https://www.burges-salmon.com/our-thinking/land-reform-scotland-act-2025-large-land-holdings-part-1/); [Scottish Land Commission](https://www.landcommission.gov.scot/news/scotland-takes-important-step-towards-fairer-use-and-ownership-of-land)).
  - It is not relevant to a typical small homestead plot.
- **Community right to buy** (Land Reform (Scotland) Act 2003/2016) applies mainly to registered community interests. Details **unconfirmed** this session.
- **LBTT** replaces SDLT. Whether LBTT has a non-resident surcharge is **unconfirmed**; I believe it has none, though the Additional Dwelling Supplement applies to extra homes.

### 2. Building on rural land

- **Framework:** Town and Country Planning (Scotland) Act 1997 as amended by the Planning (Scotland) Act 2019. **NPF4** (in force 13 Feb 2023) is part of the statutory development plan. The adoption date is from the AI summary of the gov.scot PDF, not stated in the extracted text.
- **NPF4 Policy 17 Rural homes** (quoted from the [NPF4 PDF](https://www.gov.scot/binaries/content/documents/govscot/publications/strategy-plan/2023/02/national-planning-framework-4/documents/national-planning-framework-4-revised-draft/national-planning-framework-4-revised-draft/govscot:document/national-planning-framework-4.pdf), p.65–66).
  - **(a)** New rural homes are supported where suitably scaled, sited and designed, **and** the development:
    1. is on a site allocated for housing in the LDP
    2. reuses brownfield land
    3. reuses a redundant or unused building
    4. is appropriate use or enabling development for a historic asset
    5. is "necessary to support the sustainable management of a viable rural business or croft, and there is an essential need for a worker … to live permanently at or near their place of work"
    6. is a single retirement-succession home on a viable farm
    7. is a subdivision of an existing dwelling
    8. reinstates a former dwelling or is a one-for-one replacement
  - **(b)** Proposals must consider local living, housing need and transport.
  - **(c)** In **remote rural** areas, homes are supported if they sustain fragile communities, support local housing outcomes, and suit the location, access and environment.
  - **(d)** Resettlement of previously inhabited areas is supported where the LDP identifies them.
- **Remote rural** is defined using the Scottish Government 6-fold Urban Rural Classification 2020. The April 2025 Chief Planner letter says Policy 17 is meant to be supportive ([gov.scot letter](https://www.gov.scot/publications/planning-2025-progress-update-ministerial-and-chief-planner-letter-april-2025/)).
- **Minimum size:** no Scotland-wide space standard was found (**unconfirmed**).

### 3. Off-grid

**Water abstraction under EASR.** The Environmental Authorisations (Scotland) Regulations 2018, as amended by [SSI 2025/165](https://www.legislation.gov.uk/), replaced CAR for water activities on **1 Nov 2025**. NetRegs thresholds ([NetRegs](https://www.netregs.org.uk/environmental-topics/authorisations-permits-licences-and-exemptions/authorisations-an-overview/water-abstraction-and-impoundment-authorisations/)):

| Abstraction | What you need |
|---|---|
| ≤10 m³/day | General Binding Rules; no contact with SEPA |
| >10 m³/day | EASR **registration** |
| >50 m³/day | EASR **permit** |

There was no standalone "Environmental Authorisations (Scotland) Regulations 2025"; the 2025 instrument amends the 2018 Regulations. The exact SSI 2025/165 URL was not fetched.

**Private water supplies:** Scotland has its own private-supply regulations (Water Intended for Human Consumption (Private Supplies) (Scotland) Regulations 2017, "Type B" supplies). **Unconfirmed** this session.

**Septic tanks / small sewage** ([SEPA](https://beta.sepa.scot/topics/water/septic-tanks-and-private-sewage-treatment-systems/)):
- If you cannot connect to the public sewer you "must apply to SEPA for an authorisation".
- **Registration** covers up to 10 domestic properties or 50 p.e. (one house = 5 p.e.). The fee is **£198.55**, and registrations go on a public register.
- A **permit** is needed in phosphate-sensitive catchments (e.g. Loch Leven) or above 10 properties / 50 p.e.
- CAR registrations held on 31 Oct 2025 became EASR authorisations automatically ([SEPA](https://beta.sepa.scot/regulation/authorisations-and-compliance/easr-authorisations/water-activities/discharges/discharge-of-sewage-effluent/existing-sewage-discharge-that-was-authorised-by-a-car-registration-on-31-october-2025-easr-sc-039/)).

### 4. Zoning / plan data

- **[Spatial Hub Scotland](https://data.spatialhub.scot/)** (Improvement Service):
  - Per-council Local Development Plan datasets are listed under the **OGL** and refreshed each October. The adopted plan document remains the authoritative version ([example: North Ayrshire LDP](https://data.spatialhub.scot/dataset/local_development_plans-na)).
  - The national "Local Development Plans – Scotland" dataset appears as **"Restricted Data"**, so its licence and access are **unconfirmed**.
  - The site returned HTTP 403 to automated fetches, which suggests some downloads need a login.
- **[SpatialData.gov.scot](https://spatialdata.gov.scot/)** is the national INSPIRE metadata catalogue, which includes the RoS cadastral parcels.
- **Flood maps:** SEPA flood maps exist; open-data licence **unconfirmed**.

### 5. Building code

- **Building warrant** from the local authority is required before work starts (Building (Scotland) Act 2003; Building (Scotland) Regulations 2004).
- **Building Standards Technical Handbook – Domestic, April 2026 edition:** published 9 Mar 2026, applies to warrants submitted on or after **6 Apr 2026**, free to download under OGL v3.0 ([gov.scot](https://www.gov.scot/publications/building-standards-technical-handbook-domestic-april-2026-pdf/); [building standards collection](https://gov.scot/collections/building-standards)).
- Designers use the handbook in force on the date the warrant is submitted.
- Warrant fees changed 1 Apr 2026 (procedural handbook v1.9).

### 6. Land registry & units

- **Registers of Scotland:** the map-based **Land Register** is replacing the older Sasine Register. About **59.8%** of land area is on the Land Register, ~4.6% is in progress, and ~31.6% is still in Sasines. Figure date **unconfirmed** ([Scottish Land Commission](https://www.landcommission.gov.scot/learning-from-international-cadastral-systems-for-transparency-tax-and-valuation/2-the-scottish-context)).
  - [ScotLIS](https://scotlis.ros.gov.uk/) gives free basic searching and a cadastral-map snapshot.
  - Title sheet price **unconfirmed**.
  - A per-council completion table is on [RoS](https://www.ros.gov.uk/performance/land-register-completion/progress-by-local-authority).
- **INSPIRE Cadastral Parcels (RoS):**
  - Contains ownership polygons with an **INSPIRE ID** linked to a Land Register title.
  - Downloads: CSV/ATOM for each of the 33 registration counties, updated quarterly.
  - Attribution: "© Crown copyright. Reproduced with the permission of Registers of Scotland. Contains OS data." ([SpatialData.gov.scot record](https://spatialdata.gov.scot/geonetwork/srv/api/records/2c17e031-5b71-4580-bf44-dd5250cc92a6)).
  - Third-party catalogues say the licence is OGL; RoS's own licence text was **unconfirmed**.
- **Parcel ID:** title number (e.g. "ABN12345") and INSPIRE ID. **Units:** hectares and acres.

---

## Ireland

### 1. Foreign ownership

- **No nationality restriction.** Land Act 1965 **s.45**, which required Land Commission consent for non-qualified (non-EU/EEA) buyers of agricultural land, was **repealed from 4 Nov 2005** by the Land Act 2005. "Consents will no longer be necessary for the purchase of land by non-qualified persons" ([Law Society practice note](https://www.lawsociety.ie/Solicitors/knowledge-base/Practice-Notes/Land-Act-2005---Repeal-of-Sections-12-and-45-of-the-Land-Act-1965)).
- No later law reintroducing a consent requirement was found (negative search, not proof of absence).
- **Stamp duty:** I believe the non-residential rate is 7.5% and there is no non-resident surcharge. **Unconfirmed**; the Revenue page returned 404.

### 2. Building on rural land

- **Framework:** Planning and Development Act 2000. Its replacement, the **Planning and Development Act 2024** (signed 17 Oct 2024), is commencing in phases, e.g. SIs [239/2025](https://www.irishstatutebook.ie/eli/2025/si/239/made/en/print) and [633/2025](https://www.irishstatutebook.ie/2025/en/si/0633.html) (31 Dec 2025) ([revised Act](https://revisedacts.lawreform.ie/eli/2024/act/34/section/1/revised/en/html)). Exactly which parts are in force today is **unconfirmed**.
- **Rural housing "local need":**
  - County Development Plans set local-need criteria under the **Sustainable Rural Housing Guidelines 2005** ([PDF](https://www.npf.ie/wp-content/uploads/Rural-Planning-Guidelines-13505-3.pdf)). The Guidelines restrict "urban-generated" and allow "rural-generated" housing, varying by area type (under strong urban influence, stronger rural, structurally weaker).
  - Circular PL 2/2017 asked councils to revisit local-need criteria in light of EU freedom-of-movement rules ([gov.ie circular](https://www.gov.ie/en/circular/666d6-circular-pl-22017-sustainable-rural-housing-guidelines-for-planning-authorities-2005-local-needs-criteria-in-development-plans)).
  - **The 2005 Guidelines remain in effect** until a final National Planning Statement replaces them ([South Dublin CC reply](https://meetings.southdublin.ie/Home/ViewReply/90665)).
  - **Draft Sustainable Rural and Gaeltacht Housing National Planning Statement:** endorsed by Government on **30 Jun 2026**, pending SEA/AA and consultation ([Meath Chronicle](https://www.meathchronicle.ie/2026/06/30/government-agree-new-rules-to-ease-planning-conditions-for-rural-housing/); [Agriland](https://www.agriland.ie/farming-news/macra-welcomes-end-to-rural-planning-postcode-lottery/)).
  - Press reports of the draft describe local need as having lived in the rural area for up to 7 years, with the site within about 3–10 km. **Draft and press only.**
- **Exempted development** (Planning and Development Regulations 2001, Sch 2 Pt 1):
  - Class 1 rear extension: 40 m² on a house not previously extended ([ABP report](https://www.pleanala.ie/anbordpleanala/media/abp/cases/reports/322/r322821.pdf)).
  - From **27 Jul 2026**, S.I. 340/2026 raised Class 1 to **45 m²** and Class 3 sheds and garages to **30 m²** ([Dublin City Council note](https://www.dublincity.ie/sites/default/files/2026-07/amendment-class-1-extension-size-increase-to-45sqm-and-class-3-garagessheds-increase-to-30sqm.pdf)).
  - It also added a detached rear "auxiliary" dwelling of **32–45 m²** (Class 3A), linked to the main house's services and subject to Building Regulations ([Beauchamps](https://www.beauchamps.ie/publications/24158)).
  - Exempted development cannot create a standalone new home on a bare rural site.
  - Article 9 limits still apply (e.g. Architectural Conservation Areas).

### 3. Off-grid

**Water abstraction** – Water Environment (Abstractions and Associated Impoundments) Act 2022 and Regulations 2024 (S.I. 419/2024), in force **28 Aug 2024** ([EPA](https://www.epa.ie/our-services/licensing/freshwater--marine/water-abstraction/do-i-need-to-register-or-apply-for-a-licence/); [Act](https://revisedacts.lawreform.ie/eli/2022/act/48/revised/en/html)):

| Abstraction | Requirement |
|---|---|
| <25 m³/day | No registration or licence |
| 25–1,999 m³/day | Register with EPA (no fee); EPA may require a licence |
| ≥2,000 m³/day | Licence |

A "borehole or well to provide drinking water to a single domestic dwelling" is an **exempt abstraction**.

**Domestic waste water treatment systems (septic tanks):**
- **Registration is mandatory** under the Water Services (Amendment) Act 2012 and S.I. 220/2012. The fee is €50 (it was €5 only in the 2012 early window). Failing to register is an offence with a fine of up to €5,000. Systems installed after Feb 2013 must register within 90 days.
- EPA-appointed inspectors inspect for free ([Wicklow CC leaflet](https://www.wicklow.ie/Portals/0/Documents/Water%20&%20Waste%20Water/Group-Water-Waste-Water-Grants/Domestic%20wastewater%20treatment%20system%20registration%20and%20inspection.doc); [Limerick CCC](https://www.limerick.ie/council/list-site-assessors-domestic-wastewater-treatment-systems-dwwts-including-septic-tanks)).
- **EPA Code of Practice 2021** (DWWTS, p.e. ≤10) applies to site assessments from **7 Jun 2021**. It requires site characterisation with T-tests and P-tests (Appendix D), and planning applications for one-off rural houses rely on it ([EPA site characterisation form](https://epa.ie/publications/compliance--enforcement/waste-water/2021-Code-of-Practice---Electronic-Site-Characterisation-Form-with-note.pdf); [ABP refusal example](https://www.pleanala.ie/anbordpleanala/media/abp/cases/reports/323/r323414a.pdf)). Two council forms give different percolation cut-off values, so read the Code itself before relying on a threshold.

**Grid connection and private well rules:** no source checked (**unconfirmed**).

### 4. Zoning / plan data

- **[MyPlan.ie](https://www.myplan.ie/)** is run by the Department of Housing, Local Government and Heritage with local authorities. It hosts a zoning viewer for the latest adopted county/city plans "where available", a national planning application viewer, and solar safeguarding zones.
  - The site says Department information may be reused, including commercially, with credit.
  - It links to [GeoHive](https://www.geohive.ie/) and data.gov.ie.
- **Generalised Zoning Types (GZT):** a single national harmonised zoning scheme from the MyPlan project, published as several datasets (Current Development Plans, Current LAPs, Other Current Plans, Historical). It *supplements* rather than replaces each plan's statutory zoning.
  - Seen only on [mirror listings of data.gov.ie](https://opennetzero.org/data-gov-ie/current-development-plans-gzt).
  - Licence field blank, so the licence is **unconfirmed**. Check data.gov.ie or the [Department's ArcGIS hub](https://data-housinggovie.opendata.arcgis.com/).
- **National Planning Applications** ([data.gov.ie](https://data.gov.ie/dataset/national-planning-applications)):
  - Licence: **CC BY 4.0**.
  - Formats: ESRI REST FeatureServer (points and polygons) and GeoJSON.
  - Projection: ITM (EPSG:2157).
  - Coverage: from 1 Jan 2010, updated weekly.

### 5. Building code

- Building Regulations 1997–2024 with **Technical Guidance Documents (TGDs) A–M**, free from gov.ie. The exact URL could not be fetched (403), so currency is **unconfirmed**.
- **Building Control:**
  - A **Commencement Notice** goes through the online **BCMS** portal before work starts.
  - Under BC(A)R, statutory certification needs an Assigned Certifier (registered architect, building surveyor or chartered engineer).
  - **One-off houses can opt out** of statutory certification under the Building Control (No. 2) Regulations 2015. Compliance is still required, and no Certificate of Compliance on Completion is registered.
  - Sources: [Law Society](https://epiqa-03.lawsociety.ie/link/25fef231d3f642309ae5604fe0b6f98a.aspx), [South Dublin CC](https://sdcc.ie/en/services/planning-building-control/building-control/submission-of-notices-and-applications/notices/commencement-notice-with-opt-out-declaration/), [Kerry CC](https://ciarrai.ie/opt-out-commencement-notices/).

### 6. Land registry & units

- **Tailte Éireann Land Registry** (merged PRA/OSi/Valuation Office). The registry covers **93% of the State's land mass** and "almost 90%" of titles ([Auctioneera](https://auctioneera.ie/registry-of-deeds-versus-land-registry), quoting Tailte; a Tailte [FAQ](https://tailte.ie/registry-of-deeds-faqs/) gives ~90% of land and 85% of titles instead).
  - Parcel ID = **folio number** (e.g. "MY12345F").
- **Fees** ([tailte.ie](https://tailte.ie/services/copy-services/)):
  - Plain folio copy on [landdirect.ie](https://www.landdirect.ie/): **€5**
  - Certified folio with title plan: **€40**
  - Map search: free online
  - Official map search: €40
- **Open data:** Tailte publishes valuation data, a REST API, Eircode/X-Y property locations and survey products under "a standard Creative Commons licence" ([tailte.ie open data](https://tailte.ie/services/open-data/)). Open release of the Land Registry cadastral map was **not found**.
- **Units:** hectares in official use; acres still common in the market. Coordinates use ITM (EPSG:2157).

---

## Gaps (unconfirmed this session)

The shared web-search budget ran out, so these were not checked against a primary source:
- **Taxes:** Wales LTT and Scotland LBTT non-resident rules; Irish stamp duty rates.
- **Approved Documents and standards:** England Future Homes Standard dates; BS EN 16941-1 status; Wales devolution date (31 Dec 2011).
- **Planning:** caravan planning rules; Class E detail.
- **Water:** private water supply rules in Scotland, Wales and Ireland; grid connection rules.
- **Data and registers:**
  - licence for the national Spatial Hub LDP dataset
  - licences for SEPA flood maps and GZT
  - RCI commencement date
  - ScotLIS fees
  - status of the Irish TGDs

---

# France, Spain, Portugal, Italy

Research date: 2026-10-26. The shared web-search budget ran out partway through, so Portugal and Italy rest more on direct fetches of official portals (DGT, dados.gov.pt, Normattiva, Agenzia delle Entrate, PGDL) than on searches. Anything I could not check against a source this session is marked **unconfirmed**. Légifrance returned HTTP 403 and Diário da República pages rendered empty, so some statute links point to the code or act rather than to a checked article text.

---

## France

### 1. Foreign ownership
- **Nationality:** none of the sources I consulted mentions a nationality restriction on buying rural land. I did not find a primary text that says so explicitly: **unconfirmed (no restriction found)**.
- **SAFER pre-emption (Code rural L143-1 and following):** this covers paid sales of agricultural property and bare land with an agricultural vocation. Dwellings are covered only when they are part of a farm. Exercising the right requires a decree issued at the SAFER's request. Sources: ministerial answers [AN QE 17762](https://questions.assemblee-nationale.fr/dyn/14/questions/QANR5L14QE17762.pdf) and [AN QE 119653](https://questions.assemblee-nationale.fr/dyn/12/questions/QANR5L12QE119653.pdf); [Gazette du Palais note on the decree's nature](https://www.labase-lextenso.fr/gazette-du-palais/2013-n290/de-la-nature-juridique-du-decret-autorisant-la-safer-a-exercer-son-droitde-preemption-GPL149n7). Code index: [Code rural on Légifrance](https://www.legifrance.gouv.fr/codes/texte_lc/LEGITEXT000006071367).
- **Loi Sempastous (loi n° 2021-1756 of 23 Dec 2021):** adds Code rural L333-1 and following. Share transfers that give control of a company owning or farming agricultural land need prior declaration and prefectoral control. The review is run by the SAFER and the DDT(M). The prefect's first answer can take up to about 4 months and 10 days. Sources: [Préfecture de l'Isère explainer (PDF)](https://www.isere.gouv.fr/contenu/telechargement/70856/562286/file/Loi%20Sempastous.pdf) and [Le Monde du Droit](https://www.lemondedudroit.fr/decryptages/84734-point-loi-portant-mesures-urgence-assurer-regulation-acces-foncier-agricole-structures-societaires-dite-loi-sempastous.html). Sources disagree on the go-live date: decrees came out in 2022–23, and one source says the teledeclaration portal opened in March 2023 ([Pleinchamp](https://www.pleinchamp.com/actualite/foncier-et-cessions-de-parts-sociales-le-portail-de-teledeclaration-est-actif)).
- **Contrôle des structures (Code rural L331-1 and following):** this governs authorisation to *farm* land, as opposed to owning it. Article detail is **unconfirmed** this session.

### 2. Building on rural land
- **Which rules apply:** a commune has either a PLU/PLUi (zones U, AU, A for agricultural, N for natural), a carte communale, or no document. With no document, the RNU applies with the **règle de constructibilité limitée** (Code de l'urbanisme L111-3): building is allowed only in the "parties actuellement urbanisées", with the closed list of exceptions in L111-4. Sources: [Haute-Marne prefecture RNU note (PDF)](https://www.haute-marne.gouv.fr/index.php/contenu/telechargement/17305/111695/file/12.RNU.pdf); [Dordogne prefecture extract of L111-1 to L111-26 (PDF)](https://www.dordogne.gouv.fr/contenu/telechargement/42754/340336/file/12%20-%20Extrait%20Code%20de%20l'urbanisme%20-%20RNU%20Articles%20L111-1%20%C3%A0%20L111-26%20-%20L%C3%A9gifrance.pdf); [Doctrine copy of the article](https://www.doctrine.fr/l/texts/codes/LEGITEXT000006074075/articles/LEGIARTI000006814680). Mountain communes follow a separate regime ([ANIL 2012](https://www.anil.org/documentation-experte/analyses-juridiques-jurisprudence/jurisprudence/jurisprudence-2012/regles-de-constructibilite-dans-les-communes-classees-en-zone-de-montagne-et-depourvues-de-plu/)).
- **A and N zones:** new dwellings are generally excluded, apart from **STECAL** (small exceptional sectors, L151-13) and farm-necessary housing. Source: [Corrèze DDT PLU zoning guide (PDF, 2016)](https://www.correze.gouv.fr/index.php/contenu/telechargement/14867/106409/file/guide_plu_zonage_plu_v20161003.pdf). Exact article wording is **unconfirmed**.
- **Permis de construire vs déclaration préalable:**
  - A permis de construire is required for new buildings over **20 m²** (emprise au sol or surface de plancher).
  - An **architect is mandatory above 150 m²** of surface de plancher for a new building (800 m² for agricultural buildings).
  - Instruction takes **2 months** for a maison individuelle, or 3 months in a protected sector.
  - Source: [service-public F1986](https://www.service-public.gouv.fr/particuliers/vosdroits/F1986), verified 13 Feb 2026. Déclaration préalable: [service-public F17578](https://www.service-public.gouv.fr/particuliers/vosdroits/F17578), verified 22 Oct 2026.
  - The 5 m² floor (no formality below it) and the 40 m² ceiling for extensions in PLU zone U (R421-17 f, not applicable in A/N zones) come from secondary sources only: [construires.fr](https://www.construires.fr/extension-habitation-150m2-r421-seuils/) and [panorama of thresholds](https://www.construires.fr/panorama-seuils-pc-vs-dp/). The architect threshold is assessed on the **total area after works**.
- **Certificat d'urbanisme:** the instrument for checking whether a plot is buildable before buying. Procedure detail is **unconfirmed** this session.
- **Tiny houses and résidences démontables (R111-51):** this covers dwellings without foundations that can run independently of public networks, are occupied as a main residence at least 8 months a year, and can be dismantled quickly. Formalities depend on surface. A tiny house that keeps its wheels is a caravan under R111-47. Sources: [Le Mag Juridique](https://www.lemag-juridique.com/fiches-pratiques/fiches-pratiques-public/articles/quelle-reglementation-pour-construire-tiny-houses-9307.htm); [Seban & Associés, Riséo 2020, citing a ministerial answer (PDF)](https://www.seban-associes.avocat.fr/wp-content/uploads/2020/10/Ris%C3%A9o-2020-2-Risque-et-Internet-oct-2020.pdf). These are secondary sources, so check the current R111-51 and R421-23 text.

### 3. Off-grid
- **Network servicing (L111-11):** a permit must be refused if the authority cannot say when, and by whom, the public water, sewer or electricity works "nécessaires" to the project will be done. Source: [Légifrance L111-11](https://www.legifrance.gouv.fr/codes/id/LEGIARTI000031210201/2018-06-15/); recent case law [TA Montpellier 2025](https://www.doctrine.fr/d/TA/Montpellier/2025/TA8E807760BE88C01954B8). Whether a fully autonomous house escapes this rule (because no network is "needed") is **unconfirmed**: I found no ministerial answer or Conseil d'État ruling on it. The R111-51 regime does expressly contemplate dwellings independent of networks.
- **Domestic wells and boreholes:**
  - CGCT L2224-9 requires declaring any domestic well or borehole to the mairie, on Cerfa 13837, at least one month before works.
  - Abstraction of **≤1,000 m³ per year** counts as domestic use (Code de l'environnement R214-5). Above that, the loi sur l'eau declaration or authorisation applies.
  - Sources: [DDT du Lot 2024 procedures (PDF)](https://lot.gouv.fr/index.php/contenu/telechargement/18584/141066/file/Procedures_forage_DDT46_2024_vf.pdf); [Oise prefecture leaflet (PDF)](https://www.oise.gouv.fr/contenu/telechargement/8020/53390/file/Plaquette-forage%20domestique%20.pdf); national database set up by décret 2008-652 ([AN QE 26624](https://questions.assemblee-nationale.fr/dyn/14/questions/QANR5L14QE26624.pdf)).
- **Rainwater:**
  - The **arrêté of 21 Aug 2008 was repealed** and replaced by **décret 2024-796 and the arrêté of 12 Jul 2024** (Journal officiel 13 Jul 2024, in force 1 Sep 2024).
  - Allowed household uses include WC flushing, laundry, floor washing and garden watering. Drinking, cooking and washing are excluded.
  - A filter of ≤1 mm is required upstream of storage, and indoor distribution needs a separate network.
  - Sources: [FFB](https://www.ffbatiment.fr/techniques-batiment/equipements-techniques/plomberie-sanitaire/dossier/eaux-impropres-consommation-humaine-usages-regles); [Banque des Territoires](https://www.banquedesterritoires.fr/eaux-non-conventionnelles-les-textes-fixant-le-cadre-reglementaire-pour-les-usages-domestiques-sont). Décret 2023-835 covers non-domestic uses.
  - An arrêté dated 29 Jul 2026 reportedly amends the 2024 arrêté with experimental domestic uses ([Landot blog, Aug 2026](https://blog.landot-avocats.net/2026/08/20/reut-reuse-evolution-des-regles-dutilisations-deaux-impropres-a-la-consommation-humaine/amp/)): **unconfirmed**.
- **On-site sewage (ANC):**
  - The technical rules are the arrêté of 7 Sep 2009 as amended (installations under 20 EH), with control by the SPANC under the arrêté of 27 Apr 2012.
  - Installations over 20 EH fall under the arrêté of 21 Jul 2015.
  - Sources: [Ministry ANC portal note of 2 May 2018 (PDF)](https://www.assainissement-non-collectif.developpement-durable.gouv.fr/IMG/pdf/note_du_02_mai_2018_relative_a_la_mise_en_place_des_services_publics_d_assainissement_non_collectif.pdf); ["Les règles ont changé" leaflet (PDF)](https://www.assainissement-non-collectif.developpement-durable.gouv.fr/IMG/pdf/les_regles_ont_change_cle6ca63a.pdf).
- **Minimum dwelling (rental décence, décret 2002-120 art. 4):** at least one main room of **≥9 m² with ≥2.20 m ceiling, or ≥20 m³**. Source: [CAF criteria (PDF)](https://www.caf.fr/sites/default/files/medias/101/OFFRE-DE-SERVICE/Logement/logement_decent_criteres.pdf). This rule applies to rented housing, not to construction in general.

### 4. Zoning/plan data
- **Géoportail de l'Urbanisme via API Carto, GPU module:**
  - Base URL `https://apicarto.ign.fr/api/gpu`.
  - It returns PLU/POS/CC zoning (`zone-urba`), carte communale sectors, prescriptions, SUP (servitudes d'utilité publique), and whether a commune is under the RNU, for a point or polygon.
  - Output is GeoJSON in WGS84. Access is open with no key, under the Licence Ouverte. A cap of 5,000 features per call is reported by the R `happign` documentation.
  - Sources: [data.gouv dataservice](https://www.data.gouv.fr/dataservices/api-carto-module-geoportail-de-lurbanisme-gpu); [happign docs](https://mirror.las.iastate.edu/CRAN/web/packages/happign/refman/happign.html); [IGNF/apicarto GitHub](https://github.com/IGNF/apicarto).
  - **This is the best open zoning API among the four countries.**
- **Cadastre:**
  - [cadastre.data.gouv.fr](https://cadastre.data.gouv.fr/datasets/cadastre-etalab) (Etalab) covers about 34,700 communes in the PCI Vecteur plus Strasbourg. Formats are GeoJSON and Shapefile, with GeoParquet and MBTiles for the whole country. Latest edition is 1 Sep 2026.
  - Licence is the **Licence Ouverte** ([data.gouv](https://www.data.gouv.fr/datasets/cadastre)).
  - API Carto also has a cadastre module ([GitHub](https://github.com/IGNF/apicarto)).

### 5. Building code
- **RE2020:** the energy and carbon regulation for new buildings, in the Code de la construction et de l'habitation ([CCH on Légifrance](https://www.legifrance.gouv.fr/codes/texte_lc/LEGITEXT000006074096)). New buildings **under 50 m²** may use alternative "means" requirements (CCH R172-3 instead of R172-4), and these became applicable in 2023 rather than 2022. Sources: [Ministry fiche d'application, Apr 2025 (PDF)](https://rt-re-batiment.developpement-durable.gouv.fr/IMG/pdf/20250415_fiche_application_extension_batiment_et_const_inf_50.pdf); [Banque des Territoires](https://www.banquedesterritoires.fr/re-2020-fixation-des-exigences-de-performance-energetique-et-environnementale-des-batiments).
- **DTU and Eurocodes:** sold by AFNOR, paid. Pricing is **unconfirmed**.

### 6. Land registry & units
- **Parcel ID (IDU or idpar):** 14 characters, made of INSEE commune code (5) + prefix (3, "000" unless the commune was merged) + section (2) + number (4). Example: `08478000AB0010`. Sources: [Cerema DataFoncier doc](https://doc-datafoncier.cerema.fr/doc/export/131); [Lorient agglomeration catalogue](https://geocatalogue.lorient-agglo.bzh/les-donnees-isogeo/Cadastre-graphique-d-Inzinzac-Lochrist/e606f6c91fa045bdbf98407ca3b3ca8c).
- **Title (fichier immobilier at the SPF):**
  - A paid "demande de renseignements" (form 3241). Base fee is **€12**, plus €2 postage (€0 by email). Source: [impots.gouv form 3241-NOT-SD 2026 (PDF)](https://www.impots.gouv.fr/sites/default/files/formulaires/3241-not-sd/2026/3241-not-sd_5447.pdf).
  - A commentary on CGI art. 881 D says the base covers up to 3 persons and 5 properties ([Adviz](https://advizexperts.fr/code-general-impots/article-881-d-cgi-tarifs-renseignements-hypothecaires/)): **unconfirmed**.
- **Units:** cadastral area (contenance) is shown in ha / a / ca (1 a = 100 m²). Source: general practice, **unconfirmed** this session.

---

## Spain

### 1. Foreign ownership
- **General rule:** open. The exception is defence zones: under **Ley 8/1975** and its regulation **RD 689/1978**, buyers who are **non-EU foreigners** (individuals or companies) need **military authorisation** to acquire property in "zonas de acceso restringido a la propiedad por parte de extranjeros". Notaries and registrars must require proof of that authorisation. Sources: [BOE consolidated RD 689/1978](https://www.boe.es/eli/es/rd/1978/02/10/689/con/19890415); [Notarios y Registradores, 2008](https://www.notariosyregistradores.com/doctrina/ARTICULOS/autorizacion-militar.htm). Which provinces and islands are affected is **unconfirmed** this session.
- **Golden visa abolished:** Ley Orgánica 1/2025 (BOE 3 Jan 2025), final provision 21, emptied arts. 63–67 of Ley 14/2013. The repeal took effect **3 Apr 2025**, with transitional rules for pending applications and renewals. Sources: [Cuatrecasas](https://www.cuatrecasas.com/es/spain/inmobiliario/art/pisos-turisticos-autorizacion-vecinos-fin-golden-visa); [KPMG legal alert (PDF)](https://assets.kpmg.com/content/dam/kpmgsites/es/pdf/2025/01/legal-alert-eliminacion-golden-visa.pdf.coredownload.inline.pdf).

### 2. Building on rural land
- **Who decides:** suelo rústico (or no urbanizable) is governed by **regional** law, with the state framework in RDL 7/2015 (TRLSRU).
- **Andalucía, LISTA (Ley 7/2021) and its regulation (Decreto 550/2022):**
  - Housing needed for agricultural, livestock or forestry use is an "ordinary" use.
  - An isolated single-family house with no farm link is "extraordinary" (art. 21) and is allowed only if it does not induce new settlements. It is excluded on specially protected rústico land.
  - It carries a **prestación compensatoria of 15% of the works budget** (art. 22.5).
  - Sources: [Junta de Andalucía journal article](https://ws168.juntadeandalucia.es/revistaselectronicas/raap/article/download/1385/1332/2639); [BOP Córdoba 2024 (PDF)](https://bop.dipucordoba.es/visor-pdf/30-07-2024/BOP-A-2024-2774.pdf); [BOP Córdoba 2026 (PDF)](https://bop.dipucordoba.es/visor-pdf/28-07-2026/BOP-A-2026-2532.pdf). A 1% buildability figure comes from a commercial guide only ([Interforo](https://interforoabogados.com/contenido-legal/construccion-suelo-rustico-andalucia-2026/)): **unconfirmed**.
- **Catalonia, Valencia (LOTUP, now TRLOTUP) and Galicia:** **unconfirmed** this session.
- **Unidad mínima de cultivo:** set by each autonomous community under Ley 19/1995 art. 23. Examples:
  - Valencia: 2.5 ha secano / 0.5 ha regadío (Decreto 217/1999, [DOGV PDF](https://dogv.gva.es/datos/1999/11/18/pdf/1999_9712.pdf)).
  - Murcia: 2.0–2.5 ha secano / 0.2 ha regadío for group 1 (Decreto 40/1997, [administracionpublica.com](https://www.administracionpublica.com/las-unidades-minimas-de-cultivo/)).
  - Madrid: a 2026 draft decree ([Comunidad de Madrid PDF](https://www.comunidad.madrid/transparencia/sites/default/files/07-doc.1.proyectodecreto_27-03-26.pdf)).
- **Licencia de obras and legalising illegal builds** (e.g. the Andalusian AFO regime): procedures are municipal or regional, **unconfirmed** this session.

### 3. Off-grid
- **Wells:**
  - TRLA (RDL 1/2001) **art. 54.2** allows use of groundwater and springs on one's own property up to **7,000 m³ per year**, with no concession. Water may not be used on another property.
  - New works in overexploited aquifers need authorisation. Above 7,000 m³ a concession is required.
  - Verified text: [BOE consolidated TRLA](https://www.boe.es/buscar/act.php?id=BOE-A-2001-14276), last update 28 Dec 2023.
  - The owner must notify the Confederación Hidrográfica (RD 849/1986, the RDPH). Above 3,000 m³ per year the owner must justify the volume. Sources: [CH Ebro instructions 2023 (PDF)](https://www.chebro.es/documents/20121/1255126/InstruccionesGeneralesSubterraneas-2023v3.pdf/c13c3508-cb0d-4265-b2dd-b1b9cafda166); [Administrativando](https://administrativando.es/los-pozos-inferiores-a-siete-mil-metros-cubicos-no-necesitan-autorizacion-de-confederacion-hidrografica/).
- **Sewage:**
  - TRLA **art. 100.1** prohibits discharges without prior authorisation (verified, [BOE](https://www.boe.es/buscar/act.php?id=BOE-A-2001-14276)). Single-family discharges are "urban" and can be authorised after adequate treatment ([CH Segura requirements (PDF)](https://www.chsegura.es/export/descargas/servicios/oficinavirtual/docsdescarga/Requisitos-vertidos-viviendas-unifamiliares-y-nucleos-urbanos-hasta-250-habitantes-equivalentes.pdf)).
  - In the Cantábrico basins, a declaración responsable replaces authorisation for on-plot infiltration ([BOPV 2023 (PDF)](https://www.euskadi.eus/bopv2/datos/2023/07/2303262a.pdf)).
- **Rainwater:** I found no national statute this session. Rules are regional or municipal: **unconfirmed**.
- **Off-grid power and minimum dwelling sizes:** **unconfirmed**.

### 4. Zoning/plan data
- **Catastro (DG del Catastro) INSPIRE services:**
  - WMS `http://ovc.catastro.meh.es/cartografia/INSPIRE/spadgcwms.aspx`.
  - WFS for parcels `.../INSPIRE/wfsCP.aspx`, buildings `wfsBU.aspx`, addresses `wfsAD.aspx`.
  - ATOM feeds give per-municipality bulk GML.
  - Updated about twice a year. Source: [Catastro INSPIRE page](https://www.catastro.hacienda.gob.es/webinspire/index.html).
  - Covers the "régimen común" territory. Navarra and the three Basque provinces run their own foral services. Coverage is about 95% of Spain ([IDEE record](https://idee.es/csw-codsi-idee/srv/api/records/ES_SDGC_CP)).
- **Catastro licence caveat:** the [download licence (PDF, 2011)](https://www.catastro.hacienda.gob.es/pdf/ovc/licdescargaES.pdf) **forbids redistributing original untransformed data on the Internet**. Transformed works may be used commercially with attribution to the DG del Catastro **plus the access date**. Products may not call themselves "cartografía catastral". Linking out to the Sede is allowed. Whether a newer licence supersedes this one is **unconfirmed**.
- **Zoning, SIU (Sistema de Información Urbana, Ministerio de Vivienda):** national land classes and development areas as one SHP of about 378 MB. The catalogue entry is dated 2022-03-01, so it may be stale, and it names no explicit licence. Source: [datos.gob.es](https://datos.gob.es/es/catalogo/e05233601-siu-datos-graficos). Detailed plans sit in regional portals.

### 5. Building code
- **Código Técnico de la Edificación** (RD 314/2006, amended several times). Basic documents (DB) are SE, SI, SUA, HE, HR and HS, published on [codigotecnico.org](https://www.codigotecnico.org/QueEsCTE/QueEsElCTE.html), the official ministry site. They are generally free to download, but this was **not confirmed** this session.

### 6. Land registry & units
- **Referencia catastral (urban):** 20 characters, made of 14 for the parcel (two 7-character blocks), 4 for the property, and 2 control characters. Rural references use the format province (2) + municipality (3) + sector letter + polígono (3) + parcela (5) + property (4) + control (2). Sources: [La Laguna technical tender doc (PDF)](https://www.gtt.es/wp-content/uploads/concursos/PliegoTecnicoLaLaguna.pdf); [arquitasa](https://arquitasa.com/referencia-catastral/). Rural format is secondary-sourced.
- **Registro de la Propiedad:** a nota simple costs **€9.02** online via the Colegio de Registradores. This figure comes from secondary sources ([HelpMyCash](https://www.helpmycash.com/preguntas/28577/cuanto-cuesta-pedir-una-nota-simple-por-internet/)), and an old official page said €6.01 ([registradores.org](https://www.registradores.org:444/propiedad/pags/condiciones/instrucciones.jsp)). Current fee is **unconfirmed** on the official site.
- **Units:** ha and m². Traditional regional units such as the fanega are **unconfirmed**.

---

## Portugal

### 1. Foreign ownership
- **Nationality:** no restriction on foreign buyers was found, but I did not confirm this against a primary source this session: **unconfirmed**.
- **Golden visa:** real estate was removed from the ARI investment routes by **Lei 56/2023 (Mais Habitação)**. **Unconfirmed** this session (the AIMA page failed on its TLS certificate).

### 2. Building on rural land
- **RJUE (DL 555/99), [consolidated at PGDL](https://www.pgdlisboa.pt/leis/lei_mostra_articulado.php?nid=625&tabela=leis):**
  - Art. 4 sets three routes: licença, comunicação prévia, and comunicação prévia com prazo.
  - Outside urban perimeters, art. 6 allows a "destaque" only if the split-off plot will hold a dwelling with ≤2 fogos, and bars a new destaque for 10 years.
  - Art. 6-A lists minor works with no formality: annexes ≤2.2 m high and ≤10 m², garden greenhouses <3 m and ≤20 m², solar panels within the roof area, small wind turbines ≤4 m high with ≤1.5 m rotor radius (prior notice required).
  - The site lists **DL 10/2024 (Simplex urbanístico)** as amending arts. 4, 6 and 6-A. It also shows a newer amendment, **DL 108/2026 (29 May)**, and a Retificação 29-A/2026 as the latest version.
  - Which changes came from DL 10/2024 specifically is **unconfirmed**.
- **RAN (DL 73/2009) and REN (DL 166/2008):** both restrict non-agricultural and non-ecological uses. Conditions for housing (for example, a farmer's own dwelling) are **unconfirmed** in the texts this session. Each PDM's planta de condicionantes maps them. Layers are on [dados.gov.pt, SRUP – RAN](https://dados.gov.pt/pt/datasets/srup-reserva-agricola-nacional) (CC BY 4.0, mainland, updated 6 Mar 2026).

### 3. Off-grid
- **Water:** private wells and boreholes fall under Lei 58/2005 (Lei da Água) and DL 226-A/2007 (TURH, the water-use permits). The ≤5 cv pump communication-only threshold, and whether septic discharge needs a licence, are both **unconfirmed** (the APA page returned 404 and DRE did not render).
- **Rainwater, minimum dwelling sizes (RGEU, DL 38382/1951), grid connection:** **unconfirmed**.

### 4. Zoning/plan data
- **DGT (Direção-Geral do Território), [open data page](https://www.dgterritorio.gov.pt/dados-abertos):**
  - **OGC API Features** at `https://ogcapi.dgterritorio.gov.pt/` ([docs](https://dgterritorio.github.io/ogcapi-user/)). No API key is mentioned. Licence is **CC BY 4.0**, crediting DGT.
  - Collections include `cadastro` (Cadastro Predial – Continente), CAOP 2025 boundaries, COS land cover up to 2025, OrtoSat 30 cm 2023, and **CRUS** (Carta do Regime de Uso do Solo, PDM land-use classes compiled nationally).
  - Bulk downloads from [Centro de Dados](https://cdd.dgterritorio.gov.pt/).
- **SNIT:** plans (IGT) and REN at [snit-sgt.dgterritorio.gov.pt](https://snit-sgt.dgterritorio.gov.pt/). The page rendered empty and the legacy `snit.dgterritorio.gov.pt` refused connections, so WMS URLs are **unconfirmed**.
- **Municipal PDMs:** some are published individually, for example [Águeda PDM 2024 layers](https://dados.gov.pt/pt/datasets/pdm-2024-planta-de-condicionantes-reserva-agricola-nacional).

### 5. Building code
- **RGEU (DL 38382/1951), SCE energy certification (DL 101-D/2020) and Eurocodes via IPQ:** **unconfirmed** this session.

### 6. Land registry & units
- **Cadastro Predial:** since **21 Nov 2023**, properties under the older CGPR and CPE cadastre regimes were converted into the national database (BDNCP) and given a unique **NIC** identifier. Licence is CC BY 4.0; last updated 23 Oct 2026. Source: [dados.gov.pt](https://dados.gov.pt/pt/datasets/cadastro-predial).
- **BUPi:** identification of rural and mixed property, with a public map viewer. Registration of identified land was free **"até 30 de setembro de 2026"**, a date now past; whether it was extended is **unconfirmed**. Source: [bupi.gov.pt](https://bupi.gov.pt/).
- **Other identifiers and the certidão:** tax identifier is the artigo matricial; registry identifier is the número de descrição. The certidão permanente predial is described at [justica.gov.pt](https://justica.gov.pt/Servicos/Pedir-certidao-permanente-de-registo-predial). The **€15** price and validity period are **unconfirmed** (not shown on the page).
- **Units:** ha and m². Traditional units **unconfirmed**.

---

## Italy

### 1. Foreign ownership
- **Reciprocity principle (art. 16 preleggi):** applies to non-EU buyers. EU, EEA and lawfully resident foreigners are understood to be exempt. **Unconfirmed** this session (the esteri.it reciprocity page returned 404).
- **Prelazione agraria (L. 590/1965 art. 8, as amended by L. 817/1971 art. 7):**
  - The tenant who is a coltivatore diretto, and if there is none the **neighbouring coltivatore diretto or IAP owner**, has pre-emption on sale of agricultural land.
  - They must have farmed for ≥2 years, and total holdings must not exceed 3× the family's work capacity.
  - The holder gets **30 days** after notice. If the seller fails to notify, the holder can buy the land back from the purchaser (riscatto) within 1 year of the sale's registration.
  - It does not apply to land zoned for building, industrial or tourist use.
  - Source: [Normattiva art. 8](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:legge:1965-05-26;590~art8), in force from 19 May 2020.

### 2. Building on rural land
- **DPR 380/2001 (Testo Unico Edilizia), [Normattiva](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:2001-06-06;380), last updated 28 Feb 2026:**
  - **Art. 10:** a permesso di costruire is required for new construction and major restructuring ([art. 10](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:2001-06-06;380~art10)).
  - **Art. 6 (edilizia libera):** includes ordinary maintenance, pergolas and awnings, agricultural earthworks, seasonal mobile greenhouses, temporary works removed within **180 days** (with notice), and **agricultural rainwater tanks up to 50 m³ per hectare** of cultivated land (art. 6 c.1 e-sexies). Source: [art. 6](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.del.presidente.della.repubblica:2001-06-06;380~art6), in force from 11 Dec 2025.
  - **CILA (art. 6-bis) and SCIA (arts. 22–23):** these exist, but their scope was **not checked** this session.
- **Zona E agricola (DM 1444/1968):** the commonly cited residential density limit of 0.03 m³/m² in zone E is **unconfirmed**. The Normattiva URN I tried resolved to the wrong act.
- **Farmer-only dwellings:** limiting new dwellings in zona E to imprenditori agricoli is set by regional laws (for example, Tuscany LR 65/2014, Lombardy LR 12/2005). **Unconfirmed** this session.

### 3. Off-grid
- **Wells:** R.D. 1775/1933 **art. 93** lets a landowner draw groundwater for domestic use. Act link: [Normattiva](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:regio.decreto:1933-12-11;1775~art93), last updated 13 Jun 2023. The article text did not render, so the definition of domestic use and any notification duty are **unconfirmed**. Regional rules apply.
- **Rainwater:** agricultural tanks of ≤50 m³/ha are edilizia libera (DPR 380 art. 6, above). Domestic rules are **unconfirmed**.
- **Sewage:** D.Lgs 152/2006 art. 100 c.3 is understood to leave discharges from isolated buildings to regional rules ([Normattiva act](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2006-04-03;152~art100), last updated 8 Oct 2026). The article text did not render: **unconfirmed**.
- **Minimum dwelling (DM 5 luglio 1975):** the 28 m² studio for one person, 38 m² for two, and 2.70 m ceiling height are **unconfirmed** (the Normattiva page errored).

### 4. Zoning/plan data
- **Agenzia delle Entrate cadastral cartography:**
  - **WMS 1.3.0 INSPIRE** at `https://wms.cartografia.agenziaentrate.gov.it/inspire/wms/ows01.php`.
  - Licence is **CC BY 4.0**, citing Agenzia delle Entrate. Coverage is the whole country except the provinces of Trento and Bolzano (their own cadastre).
  - The menu also lists a **WFS** and a **"Download massivo"** service; their details are **unconfirmed** (the download page returned 404).
  - Sources: [Agenzia Entrate WMS page](https://www.agenziaentrate.gov.it/portale/web/guest/schede/fabbricatiterreni/consultazione-cartografia-catastale/servizio-consultazione-cartografia); the 2020 licence change from CC BY-NC-ND to CC BY is noted on [OSM talk-it](https://lists.openstreetmap.org/pipermail/talk-it/2020-September/070789.html).
- **Zoning plans (PRG/PUC/PGT):** no national database. Plans are municipal, and some are mirrored on regional geoportals: **unconfirmed** per region.

### 5. Building code
- **NTC 2018** (DM 17 gennaio 2018, *Aggiornamento delle Norme tecniche per le costruzioni*), GU Serie Generale n. 42 of 20 Feb 2018, Supplemento Ordinario n. 8. Full text on [Gazzetta Ufficiale](https://www.gazzettaufficiale.it/eli/id/2018/02/20/18A00716/sg); the page offers the full text and PDF.
- **Eurocodes:** via UNI, paid. **Unconfirmed**.

### 6. Land registry & units
- **Parcel ID:** comune (cadastral code) + foglio + particella (+ subalterno for building units). Visible in the WMS above. The structure itself is **unconfirmed** in a primary source this session.
- **Visura catastale:** [Agenzia Entrate page](https://www.agenziaentrate.gov.it/portale/web/guest/schede/fabbricatiterreni/visura-catastale) has "Costi del servizio" and online sections. Whether it is free for owners online is **unconfirmed**.
- **Units:** ha, are, ca (cadastral area is shown in ha/are/ca). **Unconfirmed**.

---

## Open-data quick ranking (for Havenland adapters)
1. **France:** API Carto GPU (zoning, SUP, RNU flag) plus Etalab cadastre. Both use the Licence Ouverte and need no key, and they are the closest match to Havenland's US setup.
2. **Portugal:** DGT OGC API (cadastro, CRUS land-use classes, CAOP, COS, 30 cm orthophotos) and the RAN dataset, all CC BY 4.0. Cadastre coverage is partial (mainland only, with BUPi still filling the gaps).
3. **Italy:** Agenzia Entrate cadastral WMS under CC BY 4.0, with WFS and bulk download listed but not checked. There is no national zoning data.
4. **Spain:** Catastro INSPIRE WFS/WMS/ATOM is technically excellent, **but the 2011 licence forbids redistributing raw data online**, so it suits only transformed or derived display with attribution and an access date. Check whether a newer licence exists. SIU national zoning is coarse and possibly stale (2022).

---

# Germany, Netherlands, Switzerland, Poland, Czechia

Research date: 2026-10-26. I read statutes in their consolidated official versions where I could reach them: gesetze-im-internet.de, Fedlex (via the fedlex.data.admin.ch filestore), api.sejm.gov.pl (ELI), and zakonyprolidi.cz. I tested data endpoints live with `curl` on 2026-10-26.

"Unconfirmed" means I could not check the claim against a primary source this session. The WebSearch budget ran out partway through, so the remaining checks were direct fetches only.

---

## Germany

### 1. Foreign ownership
- **No nationality restriction found.** The grounds for refusing a farmland sale in [§ 9 GrdstVG](https://www.gesetze-im-internet.de/grdstvg/__9.html) are about the outcome of the sale, not the buyer:
  - an unhealthy distribution of land;
  - an uneconomic reduction or splitting of holdings;
  - a gross mismatch between price and value.
  None of them mentions the buyer's nationality.
- **Approval for farm and forest land sales.** [§ 2 GrdstVG](https://www.gesetze-im-internet.de/grdstvg/__2.html) requires approval for the sale. Under § 2 Abs. 3 Nr. 2, each Land can exempt sales below a size it chooses (*Freigrenze*). The Land-specific thresholds (e.g. 1 ha or 2 ha) are **unconfirmed** this session. Some Länder have their own agricultural-structure laws, e.g. BW ASVG. That is also unconfirmed.
- **Pre-emption by settlement companies.** [§ 4 RSiedlG](https://www.gesetze-im-internet.de/rsiedlg/__4.html) gives the non-profit *Siedlungsunternehmen* a pre-emption right. It applies to agricultural land of **2 ha or more** where the GrdstVG authority would have to refuse approval under § 9. A Land may raise the 2 ha threshold. It may also lower it temporarily.

### 2. Building on rural land
- **Outer area (*Außenbereich*).** [§ 35 BauGB](https://www.gesetze-im-internet.de/bbaug/__35.html) governs land outside built-up areas and B-Pläne. Abs. 1 lists the privileged projects:
  - farm and forestry operations (Nr. 1), where the building takes up only a minor part of the farm area;
  - horticulture;
  - utilities;
  - wind and solar, and similar.
- **Non-farm houses.** A non-farm house is a "sonstiges Vorhaben" under Abs. 2. It is allowed only if it does not impair public interests. Abs. 3 makes impairment likely in several cases, including:
  - conflict with the Flächennutzungsplan;
  - harm to the character of the landscape;
  - the risk of a *Splittersiedlung* (scattered settlement).
  **In practice a new standalone dwelling in the Außenbereich is very hard to get unless it is tied to a farm.**
- **Relaxed cases (Abs. 4).** These cover:
  - converting former farm buildings: the former use ended no more than 7 years ago, with at most 5 dwellings per farmstead (Nr. 1);
  - replacement buildings (Nr. 2–3);
  - modest extensions to at most 2 dwelling units (Nr. 5).
- **Inner area and plans.** Inner-area infill falls under [§ 34 BauGB](https://www.gesetze-im-internet.de/bbaug/__34.html). Land covered by a Bebauungsplan follows [§ 30 BauGB](https://www.gesetze-im-internet.de/bbaug/__30.html). I did not fetch these sections this session.
- **Permit procedures are set by each Land.** Bavaria is an example, under [Art. 57 BayBO](https://www.gesetze-bayern.de/Content/Document/BayBO-57):
  - Buildings up to **75 m³** gross volume need no procedure, *except in the Außenbereich*, where the limit is **20 m³**, with extra conditions.
  - Rooftop solar needs no procedure.
  - Freestanding solar needs none up to 3 m high and 9 m long, if it is allowed under § 35 Abs. 1 Nr. 8.
  - Tanks up to 50 m³ and wells need none.
  - These exemptions do not remove the duty to comply with substantive law.

### 3. Off-grid
- **Household wells.** Taking groundwater "for the household" or for the farmstead needs no permit, as long as no significant adverse effects are expected ([§ 46 Abs. 1 WHG](https://www.gesetze-im-internet.de/whg_2009/__46.html)). Under Abs. 3, Länder may require a permit anyway, or add more exemptions. Harmless infiltration of rainwater is permit-free where a regulation under § 23 allows it (Abs. 2).
- **Sewage duty is public.** Under [§ 56 WHG](https://www.gesetze-im-internet.de/whg_2009/__56.html), wastewater disposal is a duty of public-law bodies chosen by Land law, usually the municipality. Länder may shift the duty to others.
- **Mandatory connection is the key off-grid obstacle.** Municipal statutes can impose a duty to connect to and use public water supply and sewers (*Anschluss- und Benutzungszwang*). Bavaria is an example ([Art. 24 Abs. 1 Nr. 2 BayGO](https://www.gesetze-bayern.de/Content/Document/BayGO-24)). Exemptions are case by case under the municipal statute. I did not fetch any specific statute this session.
- **Small treatment plants (*Kleinkläranlagen*), under 8 m³/day.** [AbwV Anhang 1](https://www.gesetze-im-internet.de/abwv/anhang_1.html) treats the requirements as met in two cases:
  - the plant has a valid *allgemeine bauaufsichtliche Zulassung*, or is CE-marked and meets the stated conditions;
  - and it is installed, run and maintained per DWA-A 221 or the Zulassung.
  Size class 1 outflow limits are COD 150 mg/l and BOD₅ 40 mg/l. Discharging the effluent needs a water-law permit (WHG § 8). The DIN 4261 references are **unconfirmed**.
- **Rainwater cisterns.** DIN 1989 is a paid standard, and I did not verify it. Bavaria exempts tanks up to 50 m³ from building procedure (BayBO Art. 57).
- **Electricity.** I found no general duty to connect to the electricity grid in federal law. **Unconfirmed.**

### 4. Zoning/plan data
- **XPlanung** is the binding data standard for Bauleitpläne ([XLeitstelle](https://xleitstelle.de/xplanung)). I could not confirm the mandate date or transition period. There is **no single national API** for B-Pläne or F-Pläne. Plans are published per municipality or Land, and I verified no specific plan WMS this session.
- **Open ALKIS cadastre (parcels).** I checked these WFS endpoints live on 2026-10-26:

| Land | Endpoint | Licence (from GetCapabilities) |
|---|---|---|
| NRW | [wfs_nw_alkis_vereinfacht](https://www.wfs.nrw.de/geobasis/wfs_nw_alkis_vereinfacht?SERVICE=WFS&REQUEST=GetCapabilities) | dl-de/zero-2.0 |
| Berlin | [alkis_flurstuecke](https://gdi.berlin.de/services/wfs/alkis_flurstuecke?SERVICE=WFS&REQUEST=GetCapabilities) | dl-de/zero-2.0 |
| Brandenburg | [alkis_vereinf_wfs](https://isk.geobasis-bb.de/ows/alkis_vereinf_wfs?SERVICE=WFS&REQUEST=GetCapabilities) | dl-de/by-2.0 |
| Sachsen | [public_alkis/vereinf](https://geodienste.sachsen.de/aaa/public_alkis/vereinf/wfs?SERVICE=WFS&REQUEST=GetCapabilities) | free with attribution "GeoSN" |
| Hamburg | [WFS_HH_ALKIS_vereinfacht](https://geodienste.hamburg.de/WFS_HH_ALKIS_vereinfacht?SERVICE=WFS&REQUEST=GetCapabilities) | attribution LGV |
| Thüringen | [adv_alkis_wfs](https://www.geoproxy.geoportal-th.de/geoproxy/services/adv_alkis_wfs?SERVICE=WFS&REQUEST=GetCapabilities) | CC BY 4.0 |
| Hessen | [alkis/vereinf](https://www.gds.hessen.de/wfs2/aaa-suite/cgi-bin/alkis/vereinf/wfs?SERVICE=WFS&REQUEST=GetCapabilities) | free, unrestricted (§§ 18, 24 HVGG) |
| Baden-Württemberg | [WFS_LGL-BW_ALKIS](https://owsproxy.lgl-bw.de/owsproxy/wfs/WFS_LGL-BW_ALKIS?SERVICE=WFS&REQUEST=GetCapabilities) | dl-de/by-2.0 |
| Rheinland-Pfalz | [alkis_rp](https://geo5.service24.rlp.de/wfs/alkis_rp.fcgi?SERVICE=WFS&REQUEST=GetCapabilities) | dl-de/by-2.0 |
| Mecklenburg-Vorpommern | [alkis_wfs_einfach](https://www.geodaten-mv.de/dienste/alkis_wfs_einfach?SERVICE=WFS&REQUEST=GetCapabilities) | "no conditions" |
| Sachsen-Anhalt | [ALKIS_WFS_OpenData](https://www.geodatenportal.sachsen-anhalt.de/wss/service/ST_LVermGeo_ALKIS_WFS_OpenData/guest?SERVICE=WFS&REQUEST=GetCapabilities) | service is live, but its Fees field cites the Land's surveying fee regulation; **licence unclear** |
| Bayern | [WMS ALKIS-Parzellarkarte](https://geoservices.bayern.de/od/wms/alkis/v1/parzellarkarte?SERVICE=WMS&REQUEST=GetCapabilities) | "kostenfrei", **raster WMS only**; no open vector WFS found |
| Niedersachsen, Schleswig-Holstein, Saarland, Bremen | — | **unconfirmed**: the Niedersachsen endpoint was down for maintenance; I found no endpoint for the others |

- **What a parcel record contains.** An NRW feature includes:
  - `flstkennz`;
  - Gemarkung and Flur;
  - area (`flaeche`);
  - actual use (`tntxt`);
  - currency date (`aktualit`).
  That fits Havenland's "source + timestamp" rule.

### 5. Building code
- **Two layers:**
  - **federal planning law** ([BauGB](https://www.gesetze-im-internet.de/bbaug/));
  - **16 Landesbauordnungen**, which follow the Musterbauordnung, e.g. [BayBO](https://www.gesetze-bayern.de/Content/Document/BayBO).
- **Energy law.** The [GEG](https://www.gesetze-im-internet.de/geg/) applies to new buildings. Under [§ 2 Abs. 2 Nr. 8 GEG](https://www.gesetze-im-internet.de/geg/__2.html), it excludes:
  - homes meant for use less than 4 months a year;
  - homes with limited use whose expected energy use is under 25 % of year-round use.
- **Standards.** DIN norms and the Eurocodes with national annexes are paid via DIN Media; I did not verify this. Technical building rules (MVV TB) are adopted per Land. **Unconfirmed** detail.
- **Minimum dwelling or room sizes** are not in federal law. They come from the LBO or Land rules. **Unconfirmed.**

### 6. Land registry & units
- **Grundbuch (land register).** Inspection requires showing a "berechtigtes Interesse" ([§ 12 GBO](https://www.gesetze-im-internet.de/gbo/__12.html)), so ownership is **not open data**.
- **Parcel ID** = Gemarkung + Flur + Flurstück (Zähler/Nenner). The ALKIS `flstkennz` is a 20-character key, e.g. `05315005700266______`:
  - Land 05;
  - Gemarkung 3150;
  - Flur 057;
  - Zähler 00266;
  - blank Nenner and suffix.
  I confirmed this on the live NRW WFS.
- **Units:** m², ha, and Ar (100 m²). ALKIS uses ETRS89/UTM (EPSG:25832/25833).

---

## Netherlands

### 1. Foreign ownership
- **No foreign-acquisition statute was found**, and I could not confirm one from an official source this session. Treat "no restriction" as **unconfirmed but widely understood**.
- **Farmland.** I found no GrdstVG-style approval regime. **Unconfirmed.**

### 2. Building on rural land
- **New law.** The Omgevingswet has been in force since **1 January 2024** ([Rijksoverheid](https://www.rijksoverheid.nl/onderwerpen/omgevingswet)). Its instruments ([IPLO](https://iplo.nl/regelgeving/omgevingswet/)):
  - omgevingsvisie;
  - **omgevingsplan** (one per municipality);
  - omgevingsverordening (province) and waterschapsverordening;
  - **omgevingsvergunning**.
- **Transition.** Old bestemmingsplannen became part of the "omgevingsplan van rechtswege". Municipalities have until **end of 2031** to make one integrated omgevingsplan ([IPLO omgevingsplan](https://iplo.nl/regelgeving/instrumenten/omgevingsplan/)).
- **Technical rules and permit-free building.** These sit in the [Besluit bouwwerken leefomgeving (Bbl)](https://wetten.overheid.nl/BWBR0041297), which I did not fetch: the page exceeds the fetch limit. The specific permit-free limits are **unconfirmed** this session, e.g. Bbl art. 2.29 for an annex in the back-yard area.
- **Agricultural zones.** Land zoned "Agrarisch" generally does not allow new non-farm dwellings. Whether a dwelling is allowed depends on the omgevingsplan rules for the location. **Unconfirmed**, as general practice.

### 3. Off-grid
- **Groundwater abstraction.** The province is competent for drinking-water supply and for industrial use over **150,000 m³/yr** ([IPLO bevoegdheden](https://iplo.nl/thema/water/grondwater/taken-bevoegdheden-grondwater/); Bal §16.2.1; Omgevingsbesluit art. 4.3). The **waterschap is competent for "virtually all" other abstractions**. Small household rules are set in each waterschapsverordening. **Unconfirmed**: no threshold found.
- **On-site treatment (IBA) and septic tanks** outside the sewer area are regulated under the Bal and local rules. **Unconfirmed**: the IPLO page was not reachable.
- **Grid-connection duty.** Not confirmed.

### 4. Zoning/plan data
- **DSO APIs (Digitaal Stelsel Omgevingswet).** A **free API key** is required, sent in the `x-api-key` header. You request it via forms on the [developer portal](https://developer.omgevingswet.overheid.nl/formulieren/api-key-aanvragen-0/), under a Fair Use Policy, separately for pre-production and production. The Ruimtelijke Plannen API (Informatiehuis Ruimte) uses a *separate* key.
- **Endpoints I checked live:**
  - `service.omgevingswet.overheid.nl/publiek/omgevingsdocumenten/api/presenteren/v8` returns 401 without a key, so the endpoint exists.
  - `ruimte.omgevingswet.overheid.nl/ruimtelijke-plannen/api/opvragen/v4` also returns 401.
- **PDOK BRK Kadastrale Kaart.** Free, no key, licence **CC BY 4.0** (from the landing page's license link). It offers an [OGC API Features](https://api.pdok.nl/kadaster/brk-kadastrale-kaart/ogc/v1), WFS, WMS, WMTS, vector tiles and a download API. Boundaries and parcel numbers are updated **daily**, other data monthly ([PDOK](https://www.pdok.nl/introductie/-/article/kadastrale-kaart)). I tested it live.

### 5. Building code
- **The Bbl is free to read** on [wetten.overheid.nl (BWBR0041297)](https://wetten.overheid.nl/BWBR0041297). It holds both the building-technical rules and the permit-free building rules.
- **Standards.** NEN norms that the Bbl references are paid. **Unconfirmed.**

### 6. Land registry & units
- **Kadaster extract** ("Eigendomsinformatie", uittreksel kadastraal object), per the [Kadaster](https://www.kadaster.nl/producten/woning/eigendomsinformatie):
  - **€3.70** via the webshop;
  - €19.85 to €22.25 via the order form or by post.
- **What the extract shows:**
  - owner;
  - users;
  - public-law restrictions;
  - erfpacht;
  - size;
  - last sale price.
  Mortgages are sold as a separate product.
- **Parcel ID** = kadastrale gemeente + sectie + perceelnummer, e.g. Utrecht (code UTT00) / A / 1338. PDOK also gives `kadastrale_grootte_waarde` in m², and says whether the size is "Vastgesteld" (fixed) or provisional.
- **Units:** m², ha, and are (100 m²). CRS is RD New, EPSG:28992.

---

## Switzerland

### 1. Foreign ownership
- **Lex Koller (BewG).** Under [Art. 2 BewG, SR 211.412.41, version 2023-07-01](https://fedlex.data.admin.ch/filestore/fedlex.data.admin.ch/eli/cc/1984/1148_1148_1148/20230701/de/html/fedlex-data-admin-ch-eli-cc-1984-1148_1148_1148-20230701-de-html-7.html), "persons abroad" need cantonal authorisation. Exempt are:
  - permanent business premises;
  - a natural person's **main residence at their lawful, actual domicile**.
- **Who counts as a person abroad (Art. 5):**
  - EU/EFTA nationals (and covered UK nationals) **only if not domiciled in Switzerland**;
  - other nationals who have no right to settle in Switzerland.
- **Holiday homes.** Cantons may allow them within quotas (Art. 9). The national cap is **1,500 units/yr** (Art. 11; [BewV Annex 1](https://fedlex.data.admin.ch/filestore/fedlex.data.admin.ch/eli/cc/1984/1164_1164_1164/20240301/de/html/fedlex-data-admin-ch-eli-cc-1984-1164_1164_1164-20240301-de-html-4.html)). Per [BewV Art. 10](https://fedlex.data.admin.ch/filestore/fedlex.data.admin.ch/eli/cc/1984/1164_1164_1164/20240301/de/html/fedlex-data-admin-ch-eli-cc-1984-1164_1164_1164-20240301-de-html-4.html), as a rule:
  - net living area is at most **200 m²**;
  - land is at most **1,000 m²**.
- **Enforcement.** The [Federal Office of Justice](https://www.bj.admin.ch/en/acquisition-of-property-by-foreign-non-residents) (page dated 12 Feb 2026) confirms that cantons enforce the law.
- **Farmland (BGBB).** Under [BGBB, SR 211.412.11](https://fedlex.data.admin.ch/filestore/fedlex.data.admin.ch/eli/cc/1993/1410_1410_1410/20140101/de/html/fedlex-data-admin-ch-eli-cc-1993-1410_1410_1410-20140101-de-html-10.html), the newest HTML version I found is dated 2014-01-01:
  - Buying agricultural land or a farm business needs authorisation (Art. 61).
  - A main refusal ground is that the **buyer is not a Selbstbewirtschafter**, i.e. does not farm the land personally (Art. 63, Art. 9). Nationality plays no part.
  - The law covers agricultural land outside building zones (Art. 2).
  - Plots under **25 a** (15 a for vineyards) that are not part of a farm business are excluded (Art. 2 Abs. 3).
  - Land cannot be split below 25 a (Art. 58).
- **Second homes (ZWG).** Under [Art. 6 ZWG, SR 702](https://fedlex.data.admin.ch/filestore/fedlex.data.admin.ch/eli/cc/2015/886/20241001/de/html/fedlex-data-admin-ch-eli-cc-2015-886-20241001-de-html-7.html), municipalities with a second-home share above **20 %** may not permit new second homes.

### 2. Building on rural land
- **Every building needs a permit.** A permit requires that the building fits the zone's purpose and that the land is serviced ([Art. 22 RPG, SR 700, version 2026-07-01](https://fedlex.data.admin.ch/filestore/fedlex.data.admin.ch/eli/cc/1979/1573_1573_1573/20260701/de/html/fedlex-data-admin-ch-eli-cc-1979-1573_1573_1573-20260701-de-html-3.html)).
- **Agricultural zones are to be kept "largely free of buildings"** (Art. 16). Only buildings needed for farming or productive horticulture conform to the zone (Art. 16a).
- **Outside building zones** (Art. 24 ff.):
  - Exceptions need a use that is **location-bound** and no overriding interests against it (Art. 24).
  - Existing buildings are protected and may be modestly extended (Art. 24c).
  - The **cantonal authority decides on every project outside building zones** (Art. 25 Abs. 2).
- **RPG revision in force 1 July 2026.** It adds:
  - a *stabilisation target* for the number of buildings outside building zones (Art. 1, Art. 8d);
  - a **demolition premium** for removing buildings there (Art. 5a).
- **Bottom line:** a new non-farm house outside the building zone is essentially not possible.

### 3. Off-grid
- **Sewer connection.** Within the public sewer area, connection is **mandatory**. That area covers building zones, plus other areas where connection is practical and reasonable ([Art. 11 GSchG, SR 814.20](https://fedlex.data.admin.ch/filestore/fedlex.data.admin.ch/eli/cc/1992/1860_1860_1860/20250801/de/html/fedlex-data-admin-ch-eli-cc-1992-1860_1860_1860-20250801-de-html-5.html)). Outside it, wastewater must be disposed of "per the state of the art", with cantons responsible (Art. 13).
- **Groundwater wells** fall under cantonal concession or permit regimes. **Unconfirmed**: I fetched no cantonal law.

### 4. Zoning/plan data
- **geo.admin.ch REST API.** Free and keyless; I tested it live:
  - The `ch.kantone.cadastralwebmap-farbe` identify call returns the parcel number and **EGRID**.
  - `ch.are.bauzonen` returns the harmonised building zones (national 'Bauzonen Schweiz').
  - `ch.swisstopo-vd.stand-oerebkataster` shows ÖREB cadastre status per municipality.
- **ÖREB-Kataster** (public-law restrictions on land ownership). Each canton runs a standard web service with endpoints such as `getegrid` and `extract`, and it is free. Live tests:
  - [Bern](https://www.oereb2.apps.be.ch/getegrid/json?EN=2600000,1200000) returned EGRID CH507635214670;
  - [Zürich](https://maps.zh.ch/oereb/v2/getegrid/json/?EN=2683000,1248000) returned CH127792999101.
  This is the best single "what restrictions apply to this parcel" API among these five countries.
- **geodienste.ch.** It offers harmonised cantonal and communal land-use planning via [WFS](https://geodienste.ch/db/npl_nutzungsplanung_v1_2_0/deu?SERVICE=WFS&REQUEST=GetCapabilities). Its capabilities note that **cantons may charge fees**, and terms apply.

### 5. Building code
- **Cantonal building laws and communal building regulations**, under the RPG framework.
- **SIA norms** are paid; I did not verify this. Energy rules come from cantonal energy laws (MuKEn). **Unconfirmed.**

### 6. Land registry & units
- **Grundbuch (land register).** Under [Art. 970 ZGB](https://fedlex.data.admin.ch/filestore/fedlex.data.admin.ch/eli/cc/24/233_245_233/20270101/de/html/fedlex-data-admin-ch-eli-cc-24-233_245_233-20270101-de-html.html), **anyone may get, without showing an interest**:
  - the parcel designation and description;
  - the owner's name;
  - the form of ownership;
  - the acquisition date.
  Full inspection requires showing a credible interest.
- **IDs:** the **EGRID** (e.g. CH507635214670) is nationally unique. Each canton also has its own parcel number and `identDN`.
- **Units:** m², ha, and Aren (BGBB uses "Aren"). CRS is LV95, EPSG:2056.

---

## Poland

### 1. Foreign ownership
- **Foreigners Act.** The [Act of 24 March 1920 on acquisition of real estate by foreigners (Dz.U. 2017 poz. 2278)](https://api.sejm.gov.pl/eli/acts/DU/2017/2278/text/T/D20172278L.pdf) requires a permit from the **Minister of the Interior (MSWiA)** (art. 1). The Minister of Defence may object, and for farmland so may the Minister of Agriculture.
- **EEA and Swiss buyers are exempt** (art. 8 ust. 2). The farm and forest exception lasted 12 years from EU accession, so it **expired 1 May 2016**.
- **Non-EEA exemptions** include a flat, and residence for 5+ years on a permanent permit (art. 8 ust. 1). These exemptions do **not** apply in the border zone or to farmland **over 1 ha** (art. 8 ust. 3).
- **Agricultural System Act** ([Ustawa o kształtowaniu ustroju rolnego, t.j. Dz.U. 2024 poz. 423](https://api.sejm.gov.pl/eli/acts/DU/2024/423/text/T/D20240423L.pdf)). Its rules apply to all buyers, Polish or foreign:
  - **Only an individual farmer (rolnik indywidualny) may buy agricultural property** (art. 2a ust. 1), subject to a 300 ha cap.
  - **Exempt:** plots **under 1 ha** (art. 2a ust. 3 pkt 1a), close relatives, inheritance, and similar cases.
  - **Outside the Act entirely:** property where **agricultural land (użytki rolne) is under 0.3 ha** (art. 1a pkt 1 lit. b, as amended effective **5 Oct 2023**).
  - **Also outside the Act:** land designated in a local plan for non-agricultural use (art. 2 pkt 1).
  - **Pre-emption.** A qualifying tenant has the first right. Failing that, **KOWR (the National Agricultural Support Centre) has a statutory pre-emption right** (art. 3 ust. 1, 4).
  - **Farming duty.** The buyer must run the farm personally for **5 years** and may not sell it in that time (art. 2b). Whether this applies to purchases under 1 ha is **unconfirmed**.
  - **Other buyers** need a KOWR director decision (art. 2a ust. 4).

### 2. Building on rural land
- **Two planning routes.** A **local plan (MPZP)** binds where it exists. Elsewhere you need a **decision on development conditions (decyzja o warunkach zabudowy, WZ)**.
- **2023 planning reform.** Every gmina must adopt a **general plan (plan ogólny)**. Under the [amendment of 30 Apr 2026 (Dz.U. 2026 poz. 781)](https://api.sejm.gov.pl/eli/acts/DU/2026/781/text.pdf):
  - the old studia stay valid until **31 Aug 2026** (moved from 30 Jun 2026);
  - related dates moved from 1 Jul to **1 Sep 2026**.
  As of 8 Jun 2026, only 166 of 2,479 gminas had adopted a plan ogólny ([OnGeo](https://blog.ongeo.pl/wyscig-z-czasem-stan-prac-nad-planami-ogolnymi-czerwiec-2026), secondary source).
- **WZ under the reformed act.** Per [art. 61 ust. 1 pkt 1a of the Planning Act, t.j. Dz.U. 2026 poz. 538](https://api.sejm.gov.pl/eli/acts/DU/2026/538/text/T/D20260538L.pdf), a WZ requires the land to lie in an **infill area (obszar uzupełnienia zabudowy)** defined in the plan ogólny. This makes WZs for isolated rural plots much harder. The exact transitional treatment after 1 Sep 2026 is **unconfirmed**.
- **Farmland protection.** Under the [Agricultural and Forest Land Protection Act, t.j. Dz.U. 2024 poz. 82](https://api.sejm.gov.pl/eli/acts/DU/2024/82/text/T/D20240082L.pdf):
  - Re-designating **soil classes I–III** for non-farm use needs the agriculture minister's consent, given in the MPZP (art. 7). Land in infill areas is exempt.
  - Mineral soils I–IIIb and organic soils IV–VI need a **decision excluding them from production**, with fees (art. 11–12).
- **Building permit** ([Prawo budowlane, t.j. Dz.U. 2026 poz. 524](https://api.sejm.gov.pl/eli/acts/DU/2026/524/text/T/D20260524L.pdf), art. 29 ust. 1):
  - **Any detached single-family house whose zone of impact stays within its own plot needs only a notification (zgłoszenie), not a permit** (pkt 1).
  - A simplified route covers detached, max two-storey houses with **up to 70 m² footprint**, built for the investor's own housing needs (pkt 1a).

### 3. Off-grid
- **Ordinary use of water** ([Prawo wodne, t.j. Dz.U. 2026 poz. 1335](https://api.sejm.gov.pl/eli/acts/DU/2026/1335/text/T/D20261335L.pdf)). Art. 33 lets a landowner, for household or own-farm needs:
  - take water up to **5 m³/day** (annual average);
  - discharge wastewater into the ground up to **5 m³/day**.
- **No water-law permit or notification is needed** for (art. 395):
  - wells for ordinary use **up to 30 m deep** (pkt 5);
  - ordinary-use abstraction and discharge within the 5 m³/day limits (pkt 7).
- **Building law (art. 29 ust. 1).** A notification is enough for:
  - an on-site **wastewater treatment plant up to 7.5 m³/day** (pkt 5);
  - a **holding tank up to 10 m³** (pkt 6).
- **Solar and storage** need neither a permit nor a notification (art. 29 ust. 4):
  - **PV up to 150 kW**, with fire-safety agreement above 6.5 kW;
  - batteries up to 30 kWh;
  - heat pumps.
- **Duty to connect to sewers** where a network exists is under the cleanliness act (ustawa o utrzymaniu czystości). **Unconfirmed.**

### 4. Zoning/plan data
- **ULDK parcel API (GUGiK).** Free and keyless; tested live. Example: [`GetParcelByXY`](https://uldk.gugik.gov.pl/?request=GetParcelByXY&xy=21.0122,52.2297,4326&result=teryt,voivodeship,county,commune,region,parcel) returned `146510_8.0502.1/3 | mazowieckie | Warszawa | Śródmieście | 5-05-02 | 1/3`.
- **KIMP (national integration of local plans).** A WMS of local-plan boundaries and rasters ([GetCapabilities](https://mapy.geoportal.gov.pl/wss/ext/KrajowaIntegracjaMiejscowychPlanowZagospodarowaniaPrzestrzennego?SERVICE=WMS&REQUEST=GetCapabilities)); tested live.
- **Urban Register (Rejestr Urbanistyczny).** Under the 2026 amendment, planning authorities must publish their planning datasets there by **30 Nov 2026**. Vector data for existing MPZPs is due by **31 Dec 2032** (Dz.U. 2026 poz. 781, art. 56).
- **Free by law** ([Prawo geodezyjne, t.j. Dz.U. 2026 poz. 1389, art. 40a ust. 2](https://api.sejm.gov.pl/eli/acts/DU/2026/1389/text/T/D20261389L.pdf)):
  - **parcel IDs and geometry**;
  - building IDs, geometry and type;
  - DTM;
  - orthophoto;
  - topographic data;
  - the **property price register**.
  Other EGiB attributes, such as land-use or soil class, are paid (art. 40a ust. 1).

### 5. Building code
- **Prawo budowlane** is free on ISAP and ELI. The technical conditions regulation (WT, 2002, t.j. Dz.U. 2022 poz. 1225) is **marked "uznany za uchylony" (deemed repealed) as of 2026-09-21** in the [Sejm ELI API](https://api.sejm.gov.pl/eli/acts/DU/2022/1225), pursuant to Dz.U. 2019 poz. 1696. I could not identify the replacement regulation. **Unconfirmed; check before relying on WT.**

### 6. Land registry & units
- **Księgi wieczyste (land registers).** Online at [ekw.ms.gov.pl](https://ekw.ms.gov.pl/eukw_ogol/menu.do); you need the KW number. Browsing being free is **unconfirmed** (not fetched), as are copy fees.
- **Parcel ID** = TERYT unit + obręb + parcel number, e.g. `146510_8.0502.1/3`.
- **Units:** m², ha, and ar (100 m²). CRS is PL-1992, EPSG:2180.

---

## Czechia

### 1. Foreign ownership
- **Open to foreigners since 2011.** The transitional ban on foreigners buying farm and forest land was not extended past **1 May 2011**. Parliament then removed the remaining restrictions, and the change took effect around July 2011:
  - [Radio Prague](https://english.radio.cz/node/8367574);
  - [CMS](https://cms.law/en/cze/legal-updates/czech-republic-restrictions-to-be-lifted-on-foreign-purchases-of-real-estate);
  - [Mondaq](https://mondaq.com/government-statutory-law/132380/czech-republic-no-restrictions-for-foreigners-buying-property).
  These are secondary sources. **The exact repealing act is unconfirmed.**
- **No self-cultivation or approval regime for private farm sales was found.** **Unconfirmed.**

### 2. Building on rural land
- **New Building Act.** [Act 283/2021 Sb.](https://www.zakonyprolidi.cz/cs/2021-283) has been in effect since **1 Jan 2024**; I read the current version 14, valid 11 Jun to 31 Dec 2026.
- **Unbuilt area (nezastavěné území)** (§ 122):
  - Only certain uses are allowed there, including infrastructure, water management, **agriculture and forestry**, nature protection and recreation facilities.
  - **"An additional housing or recreational-stay function is not permitted"** (§ 122 odst. 2).
  - In practice, a dwelling needs a buildable area (zastavitelná plocha) in the **územní plán (municipal land-use plan)**.
- **Minor buildings (drobné stavby, Annex 1)** need no permit. Examples:
  - an accessory building up to **40 m², 5 m high**, on a family-house plot;
  - **renewable-energy installations up to 100 kW** (pt. 25, with exceptions);
  - utility connections up to 25 m.
- **Farmland protection.** Taking land out of agricultural use needs consent (§ 9 of [Act 334/1992](https://www.zakonyprolidi.cz/cs/1992-334)). **Protection classes I–II** may be taken only where another public interest clearly outweighs protection (§ 4 odst. 3).

### 3. Off-grid
- **Groundwater.** **Abstracting groundwater always needs a permit** ([§ 8 odst. 1 písm. b, Water Act 254/2001](https://www.zakonyprolidi.cz/cs/2001-254), version 46 of 1 Jun 2026). For household use there is a simplified procedure that needs no river-basin manager opinion (§ 9a).
- **Wells and small plants.** For household wells and treatment plants **up to 50 population equivalents (EO)**, the basin-manager opinion is not required (§ 55a odst. 1).
- **Discharging treated household wastewater into groundwater** is possible only if discharge to surface water is not feasible. It needs an expert opinion, and the cap is **15 m³/day** (§ 38 odst. 8).
- **Surface water.** Taking it for your own use without technical equipment is free (§ 6).
- **Design rules.** [Decree 146/2024 Sb.](https://www.zakonyprolidi.cz/cs/2024-146) on construction requirements (effective 1 Jul 2024) sets:
  - cesspools (žumpy) designed so the building can later be connected to a sewer;
  - minimum distances from wells (Annex 8).

### 4. Zoning/plan data
- **ČÚZK INSPIRE Cadastral Parcels WFS.** [GetCapabilities](https://services.cuzk.gov.cz/wfs/inspire-cp-wfs.asp?SERVICE=WFS&REQUEST=GetCapabilities) reports Fees "none" and AccessConstraints "none"; tested live.
- **Nahlížení do KN.** The free public cadastre viewer, [nahlizenidokn.cuzk.gov.cz](https://nahlizenidokn.cuzk.gov.cz/), is live.
- **National planning geoportal.** The Ministry runs the **národní geoportál územního plánování**, and planning authorities upload plan data to it (283/2021 § 21 and following provisions). The URL and API are **unconfirmed**: endpoints did not resolve from this environment.

### 5. Building code
- **Decree 146/2024 Sb.** sets the general building requirements, e.g. a habitable space (obytný prostor) of **at least 8 m²**.
- **Standards.** ČSN standards are paid. **Unconfirmed.**

### 6. Land registry & units
- **Extract of title (LV).** Owner information can be viewed via Nahlížení do KN. Paid official extracts are **unconfirmed**.
- **Parcel ID** = cadastral territory (katastrální území) code + parcel number (stavební "st." or pozemková). RÚIAN also assigns IDs. **Unconfirmed** detail.
- **Units:** m², ha, and ar. CRS is S-JTSK / Krovak, EPSG:5514.

---

# Nordics: Sweden, Norway, Finland, Denmark (+ Åland)

Research date: 2026-10-26. Anything marked **unconfirmed** could not be checked against a primary source in this session. The web-search budget ran out partway through, so several items rest on statute pages fetched directly or on secondary summaries. Plandata.dk, Ryhti, MML and Geonorge endpoints were probed live with `curl` on 2026-10-26.

---

## Sweden

### 1. Foreign ownership
- **No nationality restriction** on buying real estate. A law-firm guide says "there are no restrictions on foreigners owning real property in Sweden" ([Baker McKenzie](https://resourcehub.bakermckenzie.com/en/resources/global-corporate-real-estate-guide/europe-middle-east-and-africa/sweden/topics/real-estate-law)). I did not find an official Lantmäteriet page saying this outright: **unconfirmed**.
- **Jordförvärvslagen (1979:230)**, the land acquisition act, applies to agricultural property (*lantbruksegendom*) whatever the buyer's nationality:
  - A legal person almost always needs a *förvärvstillstånd* (acquisition permit).
  - In **glesbygd** (sparsely populated areas) and **omarronderingsområden** (land-consolidation areas), natural persons also need a permit. To get one, the buyer moves onto the property within 12 months, or shows the purchase will lastingly benefit local employment.
  - Sources: [Länsstyrelsen Värmland](https://www.lansstyrelsen.se/varmland/natur-och-landsbygd/information-till-verksamma-pa-landsbygden/forvarv-av-lantbruksfastigheter.html), [Länsstyrelsen Norrbotten](https://www.lansstyrelsen.se/norrbotten/natur-och-landsbygd/information-till-verksamma-pa-landsbygden/forvarv-av-lantbruksfastigheter/ansok-om-forvarvstillstand-for-juridisk-person.html).
  - The glesbygd areas are listed in the annex to [Jordförvärvsförordning (2005:522)](https://www.riksdagen.se/sv/dokument-lagar/dokument/svensk-forfattningssamling/jordforvarvsforordning-2005522_sfs-2005-522). Länsstyrelsen (the county board) decides. Jordbruksverket decides when a legal person buys from an individual and the value is over SEK 20 M.
- **New security screening (pending).** SOU 2024:84 proposed a new law requiring a *förvärvstillstånd* for certain transfers of ownership and use rights, judged against "väsentliga totalforsvarsintressen" (essential total-defence interests). Target in-force date was 2026-07-01 ([Regelrådet RR 2025-24](https://www.regelradet.se/download/18.35b7214e1965c77e01d5015/1745415727872/RR%202025-24.pdf), [Göteborg remissvar](https://www4.goteborg.se/prod/intraservice/namndhandlingar/samrumportal.nsf/44A864E783AFD92EC1258C4D002712C5/$File/10_EXN250324.pdf)).
  - A related bill, [Prop. 2025/26:105](https://data.riksdagen.se/dokument/HD03105) (security protection on property transfers), also targeted 2026-07-01.
  - Whether either was enacted: **unconfirmed**.

### 2. Building on rural land
- **Act and permit.** [Plan- och bygglagen (PBL 2010:900)](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/plan-och-bygglag-2010900_sfs-2010-900/). A new house outside a *detaljplan* (detailed plan) needs *bygglov* (building permit).
- **Förhandsbesked (advance ruling).** Before buying or designing, you can ask for a *förhandsbesked* on whether the site is suitable at all. A positive one is binding if you apply for bygglov within 2 years. You can't get one for marklov or rivningslov ([Boverket – förhandsbesked](https://www.boverket.se/sv/PBL-kunskapsbanken/lov--byggande/anmalningsplikt/forhandsbesked/), [Köping](https://koping.se/boende-trafik--miljo/bygglov/ansok-om-bygglov.html)).
- **Permit-free outbuildings (since 2025-12-01).** The *friggebod* and *attefallshus* exemptions were **abolished on 2025-12-01**. They were replaced by *bygglovsbefriad komplementbyggnad* (outbuilding) and *komplementbostadshus* (secondary dwelling) ([Boverket list of PBL changes](https://www.boverket.se/sv/samhallsplanering/uppdrag/avslutade-uppdrag/nytt-regelverk-for-bygglov/lista-pbl--andringar)).
  - Limits per [Malmö stad](https://malmo.se/Bo-och-leva/Bygga-och-bo/Bygga-riva-eller-forandra/Bygglov-eller-teknisk-anmalan/Nybyggnad-av-komplementbyggnad-och-komplementbostadshus.html):

    | Limit | Inside detaljplan | Outside detaljplan |
    |---|---|---|
    | Footprint per building | 30 m² | 50 m² |
    | Ridge height | 4.0 m | 4.5 m |
    | Total of all outbuildings on the plot | 45 m² | 65 m² |

  - The building must be smaller than the main house.
  - Closer than 4.5 m to the boundary needs the neighbour's written consent.
  - The old 15 m² friggebod and 30 m² attefallshus figures are now **historical**.
- **Later PBL changes.**
  - [Prop. 2025/26:172](https://regeringen.se/rattsliga-dokument/proposition/2026/03/prop.-202526172) ("Effektiv och säker byggprocess", in force 2026-07-01) changes the building process: *byggbedömare*, and split control and waste plans.
  - Certain solar installations became permit-exempt from 2026-07-01 (Prop. 2025/26:118, per a search summary: **unconfirmed** detail).
- **Strandskydd (shoreline protection).** Under [Miljöbalken 7 kap. 13–14 §§](https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/miljobalk-1998808_sfs-1998-808/) (text amended to SFS 2026:1442), it covers 100 m on land and water from the shoreline. Länsstyrelsen may extend it to at most 300 m. Building inside it needs a *dispens* (exemption) on *särskilda skäl* (special grounds).
  - Since **2025-07-01** ([Prop. 2024/25:102](https://lagen.nu/prop/2024/25:102), [Naturvårdsverket](https://www.naturvardsverket.se/vagledning-och-stod/skyddad-natur/strandskydd/)) it **no longer applies** to:
    - lakes ≤ 1 ha,
    - watercourses < 2 m wide,
    - water created after 1975-06-30.

### 3. Off-grid
- **Private well.** No permit is needed for a *vattentäkt* (water source) serving a one- or two-family property, or a farm, for household use or heating ([SFS 2025:765, MB 11 kap. 11 §](https://svenskforfattningssamling.se/sites/default/files/sfs/2025-06/SFS2025-765.pdf)). Municipalities may still impose local permit areas ([Nacka hälsoskyddsföreskrifter](https://www.nacka.se/496b1c/globalassets/kommun-politik/dokument/styrdokument/foreskrifter/lokala-halsoskyddsforeskrifter.pdf)). SGU's Normbrunn-16 guidance applies ([Skinnskatteberg copy](https://www.skinnskatteberg.se/app/uploads/2022/05/vagledning-normbrunn-16.pdf)). Wells are recorded in SGU's well archive (Brunnsarkivet). Whether the driller must report: **unconfirmed**.
- **On-site sewage.** [Förordning (1998:899) 13 §](https://rkrattsdb.gov.se/SFSDOC/17/170793.pdf):
  - A **permit (tillstånd)** from the municipal board is needed to install a system that WCs connect to.
  - Any other system (for example greywater only) needs a **notification (anmälan)**.
- **Grid.** I found no national obligation to connect a rural house to the grid or to municipal water: **unconfirmed**. Municipal water and sewage obligations apply only inside a designated *verksamhetsområde* (service area), per the general structure of Lag (2006:412), not verified this session.

### 4. Zoning/plan data
- **Lantmäteriet open data** is **CC0**, commercial use allowed ([Lantmäteriet open data](https://www.lantmateriet.se/en/geodata/our-products/open-data/), product list at [Geotorget](https://geotorget.lantmateriet.se/geodataprodukter)).
  - **High-Value Datasets** (released 2025: building polygons, addresses, reportedly cadastral) are under **CC BY 4.0 plus extra terms**. They need a personal account and an application stating intended use, according to community reports ([OSM Sweden building import](https://wiki.openstreetmap.org/wiki/Import/Catalogue/Sweden_Building_Import), [OSM forum](https://community.openstreetmap.org/t/oppna-data-fran-lantmateriet/72615?page=6)).
  - The exact licence and access terms for *fastighetsindelning* (cadastral boundaries): **unconfirmed**.
- **Detaljplaner.** Boverket runs a national plan-data effort. Whether there is a national open detaljplan API (e.g. via the "Nationella geodataplattformen"): **unconfirmed**, not researched before the search budget ran out. Expect per-municipality sources.

### 5. Building code
- **The new rules replaced BBR/EKS.**
  - Boverket's new building rules took effect **2025-07-01** and replaced most of **BBR (BFS 2011:6)** and EKS. Energy requirements stay in BBR.
  - During the transition, builders could pick old or new rules in full, until **2026-07-01**.
  - Sources: [Fastighetstidningen](https://fastighetstidningen.se/nyhet/overgangsperioden-for-nya-byggreglerna-ar-slut/), [Boverket – äldre BBR vägledning](https://www.boverket.se/sv/PBL-kunskapsbanken/regler-om-byggande/aldre-vagledning-om-bbr/), [BFS 2024:14 konsekvensutredning](https://rinfo.boverket.se/BFS2011-6/dok/BFS2024-14_Konsekvensutredning.pdf).
- The search results named BFS 2024:12 (accessibility) and BFS 2024:13 (plots). The full list of new BFS numbers: **unconfirmed**.
- The rules are published free on Boverket's site (rinfo.boverket.se).

### 6. Land registry & units
- **Fastighetsbeteckning** (property designation) is municipality + *trakt* (tract) + *block:enhet*, e.g. "Uppsala Kåbo 1:5". This is the convention, but no primary source was fetched: **unconfirmed**.
- Owner lookup is via the Lantmäteriet e-service "Vem äger fastigheten" ([Lantmäteriet](https://www.lantmateriet.se/sv/fastighet-och-mark/information-om-fastigheter/)). Business access to Fastighetsregistret goes through geodata products or resellers. Fees: **unconfirmed**.
- **Units:** m², ha. *Tunnland* is historical, about 0.49 ha: **unconfirmed**.

---

## Norway

### 1. Foreign ownership
- **No nationality rule.** [Konsesjonsloven (LOV-2003-11-28-98)](https://lovdata.no/dokument/NL/lov/2003-11-28-98) has no citizenship criterion. Exemptions depend on property type and on the buyer's kinship or odel rights.
- **Concession thresholds.** **§ 4 nr. 4:** no concession (state approval to acquire) is needed for **built-on property ≤ 100 dekar where fully cultivated and surface-cultivated land ≤ 35 dekar**. Undeveloped property, or anything above those limits, needs concession. Statsforvalteren (the county governor's office) confirmed the same values on a page updated 2024-11-26 ([Statsforvalteren Rogaland](https://www.statsforvalteren.no/nb/Rogaland/Landbruk-og-mat/Landbrukseiendommer-og-boplikt/)).
- **Boplikt (residence obligation).** Under **§ 5**, close relatives and odel-entitled buyers of built-on property with **> 35 dekar cultivated land or > 500 dekar productive forest** must move in within 1 year and live there for 5 years. Boplikt can also be a concession condition. Municipalities can impose local boplikt on year-round homes regardless of size ([Statsforvalteren](https://www.statsforvalteren.no/nb/Rogaland/Landbruk-og-mat/Landbrukseiendommer-og-boplikt/)).
- **Latest amendment.** Lovdata shows "sist endret LOV-2025-06-20-107 fra 01.07.2026". That is the new Mineral Act and only touches § 2 ([amending act](https://lovdata.no/dokument/LTI/lov/2025-06-20-107)).
  - A 2024 consultation proposed 8 amendments, on forest price control and concession for limited companies ([Vestvågøy høringssvar](https://www.regjeringen.no/contentassets/45a4d5f85f3847aeb6b90c50e4a5cb04/vestvagoy-kommune.pdf)). Outcome: **unconfirmed**.

### 2. Building on rural land
- **Act and permit.** [Plan- og bygningsloven (LOV-2008-06-27-71)](https://lovdata.no/dokument/NL/lov/2008-06-27-71). Most rural land is zoned **LNF/LNFR** (agriculture, nature, outdoor recreation and reindeer) in the *kommuneplanens arealdel* (municipal land-use plan, § 11-7). New dwellings not tied to farming need a **dispensasjon** (exemption) and a building permit (*søknadsplikt*, § 20-1).
- **§ 19-2 dispensation test.** Dispensation is refused if the interests behind the rule are "vesentlig tilsidesatt" (significantly set aside), and "fordelene … skal være klart større enn ulempene" (the benefits must clearly outweigh the drawbacks) ([§ 19-2](https://lovdata.no/dokument/NL/lov/2008-06-27-71/%C2%A719-2)).
- **§ 1-8: the 100-metre shoreline belt.** No tiltak (works) within **100 m of the shoreline**, measured horizontally at normal high water.
  - Exceptions: where the municipal plan sets another building line, and for necessary agriculture, fishing or aquaculture buildings allowed in the arealdel.
  - Source: [§ 1-8](https://lovdata.no/dokument/NL/lov/2008-06-27-71/%C2%A71-8).
- **Exempt small buildings (SAK10 § 4-1, amended FOR-2024-12-18-3185, in force 2025-01-01).** Source: [SAK10 kap. 4](https://lovdata.no/dokument/SF/forskrift/2010-03-26-488/KAPITTEL_4#KAPITTEL_4).
  - Freestanding building not for living in: BRA and BYA ≤ **50 m²**, ridge ≤ 4.0 m, eaves ≤ 3.0 m, one storey, no basement, ≥ 1.0 m from the boundary and from other buildings.
  - Farm or forestry structures in LNF: ≤ **15 m²**.
  - Notify the municipality within 4 weeks of completion.
  - These must still comply with plans, so the LNF zoning still bites.

### 3. Off-grid
- **Water.** [Drikkevannsforskriften (FOR-2016-12-22-1868)](https://lovdata.no/dokument/SF/forskrift/2016-12-22-1868) defines an *enkeltvannforsyning* as a supply to a single dwelling or holiday home (§ 3 c). Its owner is responsible for safe water (§ 5) but is **not** subject to Mattilsynet registration (§ 17). Systems over 10 m³/day face plan approval and other duties (§§ 7, 11, 18, 25).
- **Sewage.** [Forurensningsforskriften kap. 12](https://lovdata.no/dokument/SF/forskrift/2004-06-01-931/KAPITTEL_4-2) covers houses and cabins under 50 pe.
  - The **municipality** is the authority (§ 12-2), and a **permit** is needed for new discharges (§ 12-3).
  - Treatment requirements for phosphorus and BOD₅ depend on the recipient (§§ 12-8, 12-9).
  - Municipalities may adopt local regulations that replace §§ 12-7 to 12-13 (§ 12-6).
- **Grid and other obligations.** Connection obligations under pbl §§ 27-1 and 27-2 (water and sewer near a public network): **unconfirmed** this session.

### 4. Zoning/plan data
- **Cadastral map.**
  - **Matrikkelen – Eiendomskart Teig** (Kartverket) is listed in Geonorge as **open data, "no restrictions"**. It downloads as FGDB, GML, PostGIS or SOSI, with Atom feeds and yearly historical versions for 2019–2025 ([Geonorge kartkatalog API](https://kartkatalog.geonorge.no/api/search?text=matrikkelen%20eiendomskart)).
  - The **Matrikkelkart WMS** (`https://wms.geonorge.no/skwms1/wms.matrikkelkart`) answered GetCapabilities without a key. It reports "Fees: Norge digital" and "Copyright Statens kartverk", so check the terms.
  - The full matrikkel register API needs an application ([Kartverket eiendomsdata](https://www.kartverket.no/api-og-data/eiendomsdata)).
- **Plans are municipal and fragmented.** Geonorge lists per-municipality plan datasets. Some are open with REST or ArcGIS endpoints (e.g. Fredrikstad), others are "Norge digitalt begrenset" (restricted). There is no single open national plan WFS in the catalogue results ([Geonorge search "arealplaner"](https://kartkatalog.geonorge.no/api/search?text=arealplaner)).
  - Status of arealplaner.no and the national planregister API: **unconfirmed**.

### 5. Building code
- **TEK17** ([DiBK](https://www.dibk.no/regelverk/byggteknisk-forskrift-tek17), [Lovdata FOR-2017-06-19-840](https://lovdata.no/dokument/SF/forskrift/2017-06-19-840)) is free online with guidance. The latest amendment is FOR-2026-09-11-1792 (in force 2026-10-01). The standards it references (Standard Norge, SINTEF) are paid.
- **Fritidsbolig (holiday home) energy exemptions** under TEK17 § 14-5 ([kap. 14](https://lovdata.no/dokument/SF/forskrift/2017-06-19-840/KAPITTEL_14#KAPITTEL_14)):

  | Heated BRA | Chapter 14 (energy) applies |
  |---|---|
  | ≤ 70 m² | Not at all |
  | > 70 to 150 m² | Only § 14-1, § 14-3 and § 14-4 first paragraph |
  | > 150 m² | Energy frame of 100 + 1600/m² kWh/m²·yr |

  Log-wall (*laft*) houses have their own minimums: ≥ 6″ in § 14-3, ≥ 8″ in the § 14-5 tables.

### 6. Land registry & units
- **Matrikkelnummer** is kommunenummer + **gnr** (*gårdsnummer*, farm number) + **bnr** (*bruksnummer*, holding number), optionally plus fnr (*festenummer*, leasehold number) and snr (*seksjonsnummer*, section number). This is the convention: **unconfirmed** this session; Kartverket's explainer page 404'd.
- The **grunnbok** (land register) and the matrikkel are searchable via Eiendomsregisteret with login. Businesses get free real-time access by application ([Kartverket](https://www.kartverket.no/api-og-data/eiendomsdata)).
- **Unit: dekar = 1,000 m²**, used in the statute thresholds ([konsesjonsloven](https://lovdata.no/dokument/NL/lov/2003-11-28-98)).

---

## Finland

### 1. Foreign ownership
- **Act 470/2019** (Act on Permit Requirement for Certain Real Estate Acquisitions), in force **2020-01-01** ([FAOLEX/LEAP summary](https://leap.unep.org/en/countries/fi/national-legislation/act-permit-requirement-certain-property-acquisitions-2019470), [Borenius](https://www.borenius.com/legal-alerts/2019/11/29/foreign-investments-under-increased-scrutiny-in-finland/), [Castrén](https://www.castren.fi/national-security-in-tighter-focus-in-real-estate-deals-starting-in-2020/)):
  - **Non-EU/EEA** individuals and companies need **Ministry of Defence** permission.
  - So do EU/EEA entities in which a non-EU/EEA party holds ≥ 10% of the votes or equivalent control.
  - The test is national defence, border security and security of supply.
  - Refusals continue, e.g. 14 negative decisions in June 2026 ([valtioneuvosto.fi](https://valtioneuvosto.fi/en/-/236553176/fourteen-negative-decisions-on-real-estate-transactions)).
- **Ban on Russian and Belarusian buyers.**
  - Parliament approved it unanimously on **2025-04-11** ([Verkkouutiset](https://www.verkkouutiset.fi/a/eduskunta-hyvaksyi-yksimielisesti-venalaisten-kiinteistokauppojen-tayskiellon/), [Yle](https://yle.fi/a/74-20155526)). It bars buyers whose state of nationality wages a war of aggression; Russia and Belarus were designated.
  - It **took effect 2025-07-15** ([Kyiv Independent](https://kyivindependent.com/finland-bans-russians-belarusians-from-buying-property-over-security-concerns/), [Interfax](https://interfax.com/newsroom/top-stories/112724/)). The draft implementing decree went to consultation in May–June 2025 ([valtioneuvosto.fi](https://valtioneuvosto.fi/en/-/236553176/draft-decree-to-implement-total-ban-on-real-estate-acquisitions-sent-out-for-comments)).
  - Reported exemptions: dual EU/EEA citizens, and holders of a Finnish permanent EU residence permit, who still need a permit. These are from secondary sources: **unconfirmed** against the decree text.
- **Åland** (an autonomous Finnish region with its own land law):
  - Without **hembygdsrätt** (Åland regional citizenship), you need an Åland Government **jordförvärvstillstånd** (land acquisition permit) to own or hold real property.
  - Hembygdsrätt is available to Finnish citizens after **5 years' uninterrupted residence** in Åland.
  - Companies need a 5-year Åland seat and about two-thirds of partners or board with hembygdsrätt or 5 years' residence.
  - Recent decisions attach permanent-residence conditions.
  - Sources: [Info Norden – hembygdsrätt](https://www.norden.org/sv/info-norden/alandsk-hembygdsratt), [Info Norden – boende](https://www.norden.org/sv/info-norden/boende-pa-aland), [Åland Government decision 2025](https://www.regeringen.ax/sites/default/files/attachments/protocol/nr36-2025-enskild-rk1a.pdf).

### 2. Building on rural land
- **New acts from 2025-01-01.**
  - **Rakentamislaki 751/2023** (Building Act) has been in force since 2025-01-01 ([Finlex](https://www.finlex.fi/fi/lainsaadanto/2023/751); in-force date also given by [Ryhti](https://ryhti.syke.fi/en/data-in-the-system/)).
  - The old Maankäyttö- ja rakennuslaki 132/1999 continues as **Alueidenkäyttölaki** (Land Use Act) for planning.
  - The permit type is the *rakentamislupa* (building permit).
  - Section numbers and permit-free size thresholds: **unconfirmed**. Finlex is rendered in JavaScript and could not be read.
- **Outside plans.**
  - In *suunnittelutarvealue* (areas needing planning), a **suunnittelutarveratkaisu** (planning-need decision) is needed before a building permit.
  - On **shoreline (ranta-alue)**, new holiday or residential building generally requires a *ranta-asemakaava* (shore detailed plan) or a suitable *yleiskaava* (master plan), or else a **poikkeamispäätös** (exception decision).
  - This reflects alueidenkäyttölaki §§ 16, 72, 137 and 171 as I understand them: **unconfirmed** this session; verify on Finlex.
  - Ryhti does record "areas requiring planning" and "deviation decisions" ([Ryhti data content](https://ryhti.syke.fi/en/data-in-the-system/)).

### 3. Off-grid
- **Wastewater outside sewer networks.** Government Decree **157/2017** ([Finlex](https://www.finlex.fi/fi/laki/ajantasa/2017/20170157)), under Environmental Protection Act ch. 16. **Unconfirmed**, as I could not read the text:
  - Baseline treatment levels (commonly cited as BOD₇ 80%, P 70%, N 30%) and stricter levels.
  - A 2019-10-31 retrofit deadline for older properties within 100 m of shore or in groundwater areas.
  - Age-based exemptions.
- **Own well, rainwater, grid.** Private wells are legal. National permit specifics: **unconfirmed**. Grid connection obligation for a detached rural house: **unconfirmed**.

### 4. Zoning/plan data
- **Ryhti** is the national built-environment information system run by **Syke** (Finnish Environment Institute) for the Ministry of the Environment ([Ryhti](https://ryhti.syke.fi/en/), [services](https://ryhti.syke.fi/en/front-page/services/), [data content](https://ryhti.syke.fi/en/data-in-the-system/)).
  - Open data is **CC BY 4.0**.
  - **Plan indices** (open WMS and OGC API Features):
    - `paikkatiedot.ymparisto.fi/geoserver/ryhti_plan/`
    - Layers: `pub_valid_ld_plan_ix_gs` (valid asemakaava), `pub_valid_lm_plan_ix_gs` (valid yleiskaava), plus plans in preparation.
    - Probed 2026-10-26: Fees "Maksuton" (free), HTTP 200, no key.
  - **Building and permit layers:** `ryhti_building`, `ryhti_permit`, and daily CSV/JSON dumps (`open_building.json.gz`).
  - The full land-use data API currently covers only North and South Savo.
  - Deadline: municipalities must deliver plan and permit data by **2029-01-01**. Building permits must be issued in data-model format from 2026.
- **MML cadastral index map (vector).** **CC BY 4.0**, updated nightly. It contains property boundaries, boundary markers and property IDs, via MapSite download and OGC API Features ([MML product page](https://www.maanmittauslaitos.fi/en/maps-and-spatial-data/datasets-and-interfaces/product-descriptions/cadastral-index-map-vector)). The OGC API endpoint `avoin-paikkatieto.maanmittauslaitos.fi/kiinteisto-avoin/...` returned **HTTP 401** without a key, so a free API key registration is required. That the key is free: **unconfirmed**.

### 5. Building code
- Ministry of the Environment decrees (*Ympäristöministeriön asetukset*) are published free on ym.fi and Finlex, but ym.fi returned 403 to automated fetch. The post-2025 decree set under Rakentamislaki: **unconfirmed**.

### 6. Land registry & units
- **Kiinteistötunnus** (property unit identifier): usually written 14 digits as municipality (3) + village (3) + house (4) + unit (4), e.g. 091-403-0001-0001. **Unconfirmed**; the MML page 404'd.
- MML keeps the cadastre and the title register. **Lainhuuto** is the title registration. Certificate fees: **unconfirmed**.
- **Units:** m², ha.

---

## Denmark

### 1. Foreign ownership
- **Erhvervelsesloven § 1** (Acquisition of Real Property Act) ([LBK 265/2014](https://www.retsinformation.dk/eli/lta/2014/265); that consolidation ended 2018-12-05, and newer consolidations keep § 1 per the 2025 sources below):
  - Persons who neither live in Denmark nor have previously lived there for **5 years in total** need the Justice Minister's permission to acquire real property.
  - The same applies to entities without a seat in Denmark.
  - The 5 years need not be continuous.
  - **Civilstyrelsen** (Civil Affairs Agency) has decided these cases since 2018 ([Anklagemyndigheden vidensbase](https://vidensbasen.anklagemyndigheden.dk/api/Portals(6e302527-f0b3-4a5e-889a-668aa67e5491)/Print/h/6dfa19d8-18cc-47d6-b4c4-3bd07bc15ec0/VB/233a592b-4431-41c3-860f-463cacdd6351), [ft.dk answer](https://www.ft.dk/samling/20241/almdel/reu/spm/1424/svar/2161364/3066689.pdf)).
  - If you don't comply, you can be ordered to sell within 6–12 months.
- **EU/EEA citizens** can buy without permission when the property is their necessary **year-round home** or is needed for self-employment or services. They declare to Tinglysningsretten (the land registration court) that it won't be a summer or second home (BEK 764/1995, referenced in § 1 stk. 3).
- **Sommerhus (holiday homes).** [Protocol No 32 to TEU/TFEU](https://eur-lex.europa.eu/eli/treaty/tfeu_2016/pro_32/oj/eng) lets Denmark keep its second-home rules. Non-residents of any nationality need Civilstyrelsen permission for a summer house, and it is rarely granted ([eu.dk 2014 answer](https://www.eu.dk/samling/20131/almdel/euu/spm/59/svar/1103937/1322624.pdf)). Sommerhusloven's limits on year-round use: **unconfirmed**.
- **Landbrugsloven** (Agricultural Holdings Act):
  - Buyers of agricultural holdings take on a **bopælspligt** (residence obligation).
  - An individual can meet it personally or through a tenant. A company can only meet it by letting the whole dwelling to a natural person.
  - Apply for permission or exemption within 4 weeks of the deal ([lbst.dk guidance](https://lbst.dk/Media/638499811884576652/Erhvervelse_af_landbrugsejendom_ved_TVANGSAUKTION.pdf), [BEK 561/2022 via lovguiden](https://www.lovguiden.dk/loven/regelbekendtgørelsen/kapitel-3)).
  - Older sources (2007–2009) mention a personal obligation above 30 ha and an 8-year duration ([ft.dk 2009](https://www.ft.dk/samling/20091/lovforslag/l39/spm/1/svar/667205/766458.pdf)). These were reformed in 2010. Current thresholds and any education requirement: **unconfirmed**.
  - The agency may now be called "Styrelsen for Grøn Arealomlægning og Vandmiljø": **unconfirmed**.

### 2. Building on rural land
- **Planloven § 35 stk. 1** (Planning Act) ([LBK 572/2024](https://www.retsinformation.dk/eli/lta/2024/572), valid 2024-05-31 to 2026-10-22, so a newer consolidation exists):
  - In *landzone* (rural zone), subdivision, **new buildings** or changed use require a **landzonetilladelse** (rural-zone permit) from the municipality.
  - Neighbours must be notified 2 weeks before a decision (stk. 4), and permits are published.
  - In the coastal zone, a permit is granted only if the project is "helt underordnet betydning" (of entirely minor significance) to national interests (stk. 3).
- **§ 36 exemptions** include:
  - buildings **necessary for operating** an agricultural or forestry holding (nr. 3),
  - garages, carports, sheds and greenhouses **≤ 50 m²** next to a single-family house or summer house, if no new dwelling is created (nr. 8),
  - extensions of a year-round house up to **500 m²** total floor area (nr. 10).
- **Building permit.** A **byggetilladelse** (building permit) is needed under [BR18](https://bygningsreglementet.dk/). The detailed permit-exempt list (BR18 ch. 1): **unconfirmed**.

### 3. Off-grid
- **Water.** Vandforsyningsloven (Water Supply Act) requires permits for abstraction. Single-household well exemptions, and the municipal power to require connection to a waterworks: **unconfirmed**.
- **Sewage.** Under spildevandsbekendtgørelsen and the Environmental Protection Act § 19, a soakaway (*nedsivningsanlæg*) needs a municipal permit: **unconfirmed**. Plandata.dk publishes sewer catchments (`kloakopland`) and connection-obligation areas (`tilslutningspligtomraade`) as layers, so a site's status can be read from data.
- **District heating.** Whether the obligation to connect was removed in 2019: **unconfirmed**.

### 4. Zoning/plan data
- **Plandata.dk WFS** (`https://geoserver.plandata.dk/geoserver/wfs`, run by Plan- og Landdistriktsstyrelsen). Probed 2026-10-26:
  - GetCapabilities reports **Fees: NONE, AccessConstraints: NONE**, no login.
  - Layers include `pdk:theme_pdk_zonekort_v` (by/land/sommerhus zone map), `theme_pdk_lokalplan_vedtaget` (adopted local plans), `theme_pdk_kommuneplanramme…` (municipal plan frames), `theme_pdk_landzonetilladelse_vedtaget_v` (granted rural-zone permits), `theme_pdk_byggefelt_vedtaget` (building fields), `theme_pdk_byzonesommerhusomraade_vedtaget`, `theme_pdk_tilslutningspligtomraade_vedtaget_v` and `theme_pdk_kloakopland_vedtaget`.
  - National directive services sit at `gisp.bpst.dk`, e.g. Fingerplan.
  - Sources: [Plandata WFS intro](https://www.plandata.dk/webservices/introduktion-til-webservices/wfs), [plandata.dk](https://www.plandata.dk/).
  - Licence text not stated on the page.
- **Datafordeleren** distributes MAT (cadastre), BBR (building register), DAR (addresses), EJF (owners), VUR (valuation) and GeoDanmark. It needs **user registration and an API key**. After **2027-01-15**, only API-key or OAuth access will work ([datafordeler.dk](https://datafordeler.dk/)). Cost: **unconfirmed** (historically free).

### 5. Building code
- **BR18** is published on [bygningsreglementet.dk](https://bygningsreglementet.dk/). The current version is "BR18 (Aktuelt)"; the previous historical version is 2025-07-01 to 2025-12-31. Municipalities are the building authority. Whether a BR25 is coming: **unconfirmed**.

### 6. Land registry & units
- **Matrikelnummer + ejerlav** (cadastral district) identify a parcel, from MAT via Datafordeleren. **Tingbogen** (land register) is at tinglysning.dk. Whether its public search is free: **unconfirmed**.
- **Units:** m², ha. *Tønde land* is historical, about 0.55 ha: **unconfirmed**.

---

## Cross-country takeaways for Havenland
- **Ready-to-use open plan or zoning APIs:**
  - **Denmark's Plandata.dk WFS** is the best of the four. It is free and keyless, and has national zone map, local plans, rural-zone permits and connection-obligation areas.
  - **Finland's Ryhti** plan-index WFS/OGC API is CC BY 4.0 and keyless. National plan coverage is still filling in, with a 2029 deadline.
- **Cadastre:**
  - Norway: Eiendomskart Teig, open download, plus a keyless WMS.
  - Finland: MML, CC BY 4.0, free key.
  - Denmark: MAT via Datafordeler, key required.
  - Sweden: HVD terms with an application required. **Unconfirmed**.
- **Hard legal gates to model as flags, not guesses:**
  - Norway: LNF dispensation and the 100 m shoreline belt.
  - Sweden: strandskydd (100 m, extendable to 300 m) and förhandsbesked.
  - Denmark: landzonetilladelse and the coastal zone.
  - Finland: suunnittelutarve and shoreline planning.
- **Foreign-buyer gates:**
  - Denmark: 5-year residence rule, and summer houses are effectively closed to non-residents.
  - Finland: non-EU/EEA buyers need a Ministry of Defence permit; Russian and Belarusian buyers banned since 2025-07-15.
  - Åland: hembygdsrätt.
  - Sweden and Norway: no nationality rules, only farm-land permit or concession regimes.

---

# Australia, New Zealand, Japan

Research date: 26 October 2026. "Unconfirmed" means I could not check the claim against a fetched primary source in this session. Many NZ government sites (building.govt.nz, environment.govt.nz, legislation.govt.nz, parliament.nz) block automated fetches, and the shared web-search budget ran out partway through. Those items are flagged. Not legal advice.

---

## Australia

### 1. Foreign ownership

- **Federal law:** Foreign Acquisitions and Takeovers Act 1975 (FATA), administered by Treasury/FIRB, with the ATO enforcing residential rules.
- **Residential land:** Foreign persons generally must notify and get approval "regardless of value", so the threshold is A$0 ([FIRB, Residential land, updated 1 Jul 2026](https://foreigninvestment.gov.au/guidance/types-investments/residential-land)).
- **Vacant residential land:** Approval generally comes with conditions: construction must be completed within 4 years, and the land cannot be sold until it is (same page). The ATO has won civil penalties for breaches: A$370k ([ATO media](https://www.ato.gov.au/media-centre/land-banking-foreign-investor-busted-by-ato)) and A$508k ([ATO media](https://www.ato.gov.au/media-centre/ato-secures-second-civil-penalty-against-residential-land-bankers)).
- **Ban on established dwellings:** Originally set for 1 Apr 2025 to 31 Mar 2027. The **2026–27 Budget extended it to 30 June 2029** ([FIRB residential land page](https://foreigninvestment.gov.au/guidance/types-investments/residential-land); [Guidance Note 6 v5, Jun 2026](https://foreigninvestment.gov.au/sites/foreigninvestment.gov.au/files/2026-06/guidance-note-6-residential-land-v5.pdf); [ATO "types of property a foreign person can buy"](https://www.ato.gov.au/individuals-and-families/investments-and-assets/foreign-investment-in-australia/types-of-property-a-foreign-person-can-buy)).
  - The ban covers temporary residents and foreign-owned companies.
  - Exceptions are narrow: redevelopment that genuinely increases housing stock, build-to-rent, and the PALM scheme.
  - Foreign persons can still apply to buy **vacant land** or **new dwellings**.
- **Vacancy fee:** An annual fee applies if a foreign-owned dwelling is not residentially occupied or rented for more than 183 days a year (FIRB residential page).
- **Agricultural land:** Notification is required once **cumulative** agricultural land holdings exceed **A$15m**. This threshold is **not indexed**, so it is still A$15m for 2026 ([FIRB monetary thresholds](https://foreigninvestment.gov.au/guidance/general/monetary-thresholds); [Agricultural land guidance, updated 2 Jan 2026](https://foreigninvestment.gov.au/guidance/types-investments/agricultural-land)).
  - Foreign government investors: A$0.
  - Investors from Chile, New Zealand and the US: >A$1,498m for 2026, indexed ([2026 thresholds PDF](https://foreigninvestment.gov.au/sites/foreigninvestment.gov.au/files/2025-12/monetary-threshold-2026.pdf), via search snippet).
  - Thai investors: >A$50m, not indexed.
  - FIRB expects an "open and transparent sale process" in which Australians had an opportunity to bid.
- **Registers:** Buyers and sellers of agricultural land and water entitlements must register with the **Register of Foreign Ownership of Australian Assets**, as must residential buyers. This register took over from the older Agricultural Land and Water registers; the takeover is stated on FIRB pages, but no fetched page gives the changeover date (unconfirmed) ([FIRB agricultural land](https://foreigninvestment.gov.au/guidance/types-investments/agricultural-land)).
- **FIRB fees, 2026–27:** Fees are indexed every 1 July. [Schedule of Fees v8](https://foreigninvestment.gov.au/sites/foreigninvestment.gov.au/files/2026-06/schedule-of-fees-v8.pdf), via search snippet, gives these residential fees (other than established dwellings):

  | Consideration | 2026–27 fee | 2025–26 fee |
  |---|---|---|
  | Under A$75k | A$4,600 | A$4,500 |
  | A$1m or less | A$15,600 | A$15,100 |
  | A$2m or less | A$31,300 | A$30,300 |

- **State surcharges on foreign buyers:**

  | State | Duty surcharge | Land tax surcharge |
  |---|---|---|
  | **NSW** | Surcharge purchaser duty **9%** from 1 Jan 2025; it was 8% from 2017 to 2024 ([Revenue NSW SPD](https://www.revenue.nsw.gov.au/taxes/spd)) | **5%** of land value from the 2025 land tax year, with no tax-free threshold. It was 4% in 2023–24 ([Revenue NSW](https://www.revenue.nsw.gov.au/taxes-duties-levies-royalties/land-tax/surcharge-land-tax/what-is-surcharge-land-tax)) |
  | **Victoria** | Foreign purchaser additional duty **8%**, on residential property ([SRO Vic, updated 29 Sep 2026](https://sro.vic.gov.au/buying-property/foreign-purchasers-property/calculating-foreign-purchaser-additional-duty)) | Absentee owner surcharge reportedly 4% from the 2024 land tax year (unconfirmed on SRO) |
  | **Queensland** | Additional foreign acquirer duty reportedly **8%** from 1 Jul 2024 | Foreign land tax surcharge reportedly **3%** from 30 Jun 2024 ([PwC Qld Budget 2024–25](https://pwc.com.au/tax/tax-alerts/queensland-2024-25-budget.html); unconfirmed on qro.qld.gov.au) |
  | **Tasmania** | Foreign investor duty surcharge **8%** on residential land and **1.5%** on primary production land, from 1 Apr 2020 ([SRO Tas rates](https://sro.tas.gov.au/property-transfer-duties/foreign-investor-duty-surcharge/rates-of-surcharge)) | Separate foreign investor land tax surcharge (rate not fetched) |

  In NSW, surcharge purchaser duty applies to residential land. Whether a rural lot with a house counts as "residential" for this purpose was not confirmed.

### 2. Building on rural land

Australia has a two-step system in every state: **planning/development approval** (land use) and **building approval/permit** (NCC compliance). The two are separate.

- **NSW**
  - The Standard Instrument LEP rural zones are:
    - RU1 Primary Production
    - RU2 Rural Landscape
    - RU3 Forestry
    - RU4 Primary Production Small Lots
    - RU5 Village
    - RU6 Transition
  - Zone purposes are described in a [2008 DPE practice note reproduced by Dungog Council](https://www.dungog.nsw.gov.au/files/assets/public/councildocuments/lga-situation-analysis/appendices.pdf).
  - Dwelling houses are generally "permitted with consent" in RU1, RU2, RU4, RU5 and RU6, but each council's LEP land-use table decides this. See for example [The Hills Council submission](https://www.parliament.nsw.gov.au/lcdocs/submissions/92415/0091%20The%20Hills%20Shire%20Council.pdf).
  - The key control is a local clause, usually **cl. 4.2A "Erection of dwelling houses on land in certain rural zones"**. A dwelling is allowed only if the lot is at least the minimum on the **Lot Size Map**, or falls under an exception (existing holding, pre-plan lot, replacement dwelling).
  - Minimum lot sizes are council-specific and often 40–100+ ha. For example, Eurobodalla has a 100 ha RU1 minimum ([clause 4.6 variation example](https://www.esc.nsw.gov.au/__data/assets/pdf_file/0010/274393/DA0550-25-Attachment-Applicants-Clause-4.6-Variation-Request.pdf)), and Yass Valley proposed cutting its minimum from 80 to 40 ha ([NSW Planning Portal](https://www.planningportal.nsw.gov.au/ppr/lep-decision/amendment-no-1-amend-yass-valley-lep-2013-reduce-rural-minimum-lot-size-and-lot)).
  - Approval routes are a DA under the EP&A Act 1979 or Complying Development (Codes SEPP). A building certificate (Construction Certificate) is also required.
  - In 2025, a parliamentary inquiry on rural second dwellings was underway ([Law Society letter](https://www.lawsociety.com.au/sites/default/files/2025-12/Ltr%20to%20Select%20Committee%20on%20Rural%20Housing%20and%20Second%20Dwellings%20Reform%20-%2020.10.25%20%281%29.pdf)).
- **Victoria**
  - Under the Farming Zone, **clause 35.07-1** (VPP, amendment VC309, 12/05/2026), a dwelling needs **no permit only if** it is the only dwelling on the lot and the lot is at least the area in the schedule. **If no area is specified, the default is 40 ha**. Smaller lots need a permit ([VPP ordinance via API](https://api.app.planning.vic.gov.au/planning/v2/generate/case/ordinanceNumber/35.07)).
  - Schedules vary: Moorabool uses 15 ha on mapped land and 40 ha elsewhere; Shepparton uses 10 ha on intensive agriculture land ([Moorabool](https://haveyoursay.moorabool.vic.gov.au/projects/download/20208/ProjectDocument); [Wangaratta fact sheet](https://www.wangaratta.vic.gov.au/files/assets/public/v/1/files/forms-amp-permits/planning/planning-fact-sheet-dwellings-and-subdivisions-in-the-farming-zone.pdf)).
  - Councils "discourage" dwellings on lots under 40 ha.
  - The Green Wedge Zone and Rural Conservation Zone are stricter (unconfirmed detail).
  - A separate building permit is required under the Building Act 1993.
- **Queensland**
  - The Planning Act 2016 and each council's planning scheme (Queensland Planning Provisions zones, e.g. "Rural zone") decide whether a dwelling house is accepted development or assessable. Building approval under the Building Act 1975 is separate, usually from a private certifier (unconfirmed; no fetch).
- **Tasmania**
  - The statewide **Tasmanian Planning Scheme** (State Planning Provisions plus Local Provisions Schedules) uses the Rural Zone and Agriculture Zone. Dwellings in the Agriculture Zone are discretionary (unconfirmed; no fetch).
- **Bushfire (all states):** Rural sites are usually bushfire-prone, which brings AS 3959 BAL construction and, in NSW, *Planning for Bushfire Protection* (unconfirmed; no fetch). This is very relevant to a homestead design tool.

### 3. Off-grid

- **Legality:** Off-grid living is legal. No fetched source showed any obligation to connect to the grid (unconfirmed as an explicit statement).
- **Bores**
  - NSW: The Water Management Act 2000 gives **basic landholder rights** (domestic and stock) without a water access licence. A **water supply work approval** may still be needed to construct the bore, and a licensed driller is required. I could not fetch WaterNSW or DCCEEW (403/404), so this is unconfirmed.
  - Victoria: The Water Act 1989 gives a private right to take water for domestic and stock use without a take licence. A **bore construction licence** is needed from the rural water corporation (e.g. Southern Rural Water, Goulburn-Murray Water). Unconfirmed; no fetch.
- **Rainwater tanks**
  - NSW: **BASIX** applies to "all new residential developments" and sets water, energy and thermal targets. The standards were increased on 1 Oct 2023 ([NSW Planning Portal BASIX](https://www.planningportal.nsw.gov.au/development-and-assessment/basix)). Tanks are a common way to meet the water target, but the page does not mandate them.
  - Victoria: The 6-star rules for new houses require a rainwater tank (for toilets) or solar hot water (unconfirmed).
- **On-site sewage**
  - National standard: AS/NZS 1547:2012, *On-site domestic wastewater management*.
  - NSW: Approval under **Local Government Act 1993 s68** (install/operate a system of sewage management), issued by the council (unconfirmed; no fetch).
  - Victoria: Under the **Environment Protection Act 2017** (from 1 Jul 2021), the council issues the onsite wastewater management system permit for systems up to 5,000 L/day; EPA handles larger ones (unconfirmed; EPA page 404).
  - Queensland: Plumbing and Drainage Act 2018 (unconfirmed).
- **Minimum dwelling size:** There is no national minimum in the NCC. Councils may set one in DCPs or covenants (unconfirmed).

### 4. Zoning/plan data

- **NSW zoning and lot size**
  - ArcGIS REST: `https://mapprod3.environment.nsw.gov.au/arcgis/rest/services/Planning/EPI_Primary_Planning_Layers/MapServer` ([live JSON](https://mapprod3.environment.nsw.gov.au/arcgis/rest/services/Planning/EPI_Primary_Planning_Layers/MapServer?f=json)).
  - Layers: 0 Heritage, 1 Floor Space Ratio, **2 Land Zoning**, 3 Land Reservation Acquisition, **4 Lot Size**, 5 Height of Building, 6 Land Application. Max 10,000 records; JSON/GeoJSON.
  - Licence: the NSW Planning open-data portal lists **CC BY 4.0** ([Planning Portal open data](https://www.planningportal.nsw.gov.au/opendata/dataset/environmental-planning-instrument-land-reclassification/resource/996a0387-5951-41f5-84de-c39bc1bee5a5)).
  - There is also a `ePlanning/Planning_Portal_Principal_Planning/MapServer` service.
- **NSW cadastre**
  - `https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Land_Parcel_Property_Theme/MapServer` ([JSON](https://portal.spatial.nsw.gov.au/server/rest/services/NSW_Land_Parcel_Property_Theme/MapServer?f=json)).
  - Layers: 8 Lot, 9 Easement, 12 Property, and others. Max 2,000 records; JSON/GeoJSON/PBF.
  - The licence is not shown in the service metadata. CC BY 4.0 is widely stated but unconfirmed in this session.
- **Victoria**
  - Vicmap Planning zone polygons: **CC BY 4.0**, updated **weekly**, with WFS/WMS on `opendata.maps.vic.gov.au` GeoServer; custodian is the Department of Transport and Planning ([DataVic](https://discover.data.vic.gov.au/dataset/vicmap-planning-planning-scheme-zone-polygon)).
  - Ordinance text is machine-readable via `https://api.app.planning.vic.gov.au/planning/v2/...` ([example: clause 35.07](https://api.app.planning.vic.gov.au/planning/v2/generate/case/ordinanceNumber/35.07)).
  - Vicmap Property (cadastre) is also on DataVic (licence not fetched).
- **Queensland cadastre**
  - `https://spatial-gis.information.qld.gov.au/arcgis/rest/services/PlanningCadastre/LandParcelPropertyFramework/MapServer` ([JSON](https://spatial-gis.information.qld.gov.au/arcgis/rest/services/PlanningCadastre/LandParcelPropertyFramework/MapServer?f=json)).
  - Layers: 4 Cadastral parcels, 50 Properties, 13 Tenure, 0 Addresses, 20 LGAs. © State of Queensland 2026; max 4,000 records; JSON/GeoJSON/PBF.
  - The QSpatial licence was not fetched; it is commonly CC BY 4.0 (unconfirmed).
  - Queensland zoning is per council, with no single statewide zoning layer confirmed.
- **Tasmania:** theLIST (Land Information System Tasmania) publishes cadastre and Tasmanian Planning Scheme zones (unconfirmed; no fetch).
- **National:** Geoscape (G-NAF is open; cadastre and buildings are commercial) (unconfirmed).

### 5. Building code

- The **National Construction Code (NCC)** is published by the ABCB.
- **NCC 2025** (Volumes One, Two, Three and the Housing Provisions Standard) is available online and as PDF, alongside NCC 2022 ([ncc.abcb.gov.au](https://ncc.abcb.gov.au/); [NCC 2025 edition page](https://ncc.abcb.gov.au/editions/ncc-2025)).
- State adoption dates for NCC 2025 were not confirmed; the ABCB lists them on its NCC 2025 hub.
- The NCC has been free to access (with registration) since 2015 (unconfirmed in fetched text).
- Houses are Class 1a, covered by NCC Volume Two and the Housing Provisions.

### 6. Land registry & units

- **System:** Torrens title, run by each state registry.
- **Parcel identifiers**
  - NSW: Lot/DP (Deposited Plan) or Lot/SP (Strata Plan).
  - Victoria: Lot/PS or LP, plus Volume/Folio.
  - Queensland: Lot/RP or Lot/SP.
  - These appear as attributes in the cadastre services above.
- **Title search fees:** Typically about A$15–30 through state registries or brokers (unconfirmed; no fetch).
- **Units:** m² and ha officially; acres are common colloquially.

---

## New Zealand

### 1. Foreign ownership

- **Law:** Overseas Investment Act 2005 (OIA), administered by the Overseas Investment Office within LINZ.
- **Sensitive land:** Consent is needed for overseas investment in "sensitive land". This includes **residential land** and **non-urban land of 5 ha or more**. Non-urban land includes all farm land, and anything not both urban and used for commercial, industrial or residential purposes ([LINZ, Land types and areas](https://www.linz.govt.nz/overseas-investment/discover/our-investment-pathways/investing-land-provide-benefit-new-zealand/identifying-sensitive-land/land-types-and-areas)). Other triggers include islands (0.4 ha), foreshore, and land adjoining conservation land.
- **Farm land**
  - Consent requires the **farm land benefit test**.
  - Before contracting with an overseas person, the land must be **advertised** on the open market for at least **30 working days**, both online and in one print edition (local newspaper property section or real-estate publication), within 12 months before the application ([LINZ farm land advertising](https://www.linz.govt.nz/overseas-investment/sell/farm-land-advertising)).
  - Class exemptions are listed under a 2024 Gazette notice ([LINZ exemptions](https://www.linz.govt.nz/overseas-investment/discover/exemptions/exemption-farm-land-advertising-requirements)).
- **Residential land (2018 ban)**
  - These people can buy without consent ([LINZ, buying residential property](https://www.linz.govt.nz/oio/live)):
    - NZ citizens.
    - Ordinarily resident residence-class visa holders.
    - **Australian and Singaporean citizens**.
    - Ordinarily resident Australian and Singaporean permanent residents.
  - Temporary visa holders cannot buy.
  - Fees: NZ$2,040 for residential land that is not otherwise sensitive (10 working days); NZ$16,900 for residential land that is otherwise sensitive (30 working days).
- **2025 change for investor visa holders:**
  - **Who:** Active Investor Plus, Investor 1 and Investor 2 visa holders.
  - **What they can buy:** One residential or lifestyle property worth **more than NZ$5m** (land plus fixtures), or land plus construction totalling more than NZ$5m.
  - **Limits:** The pathway cannot be used for land that is otherwise sensitive.
  - **Consent:** Generally granted in about 5 working days ([LINZ investor visa guidance, Mar 2026](https://www.linz.govt.nz/sites/default/files/doc/guidance-investor-visa-holders-long-form-march2026.pdf); [LINZ node](https://www.linz.govt.nz/node/14059)).
  - **Start date:** Reported as **6 March 2026** ([interest.co.nz](https://www.interest.co.nz/category/tag/overseas-investment-act)). This date was not confirmed on a LINZ page.
- **OIA reform:** The **Overseas Investment (National Interest Test and Other Matters) Amendment Act 2025** (assented 19 Dec 2025; [legislation.govt.nz](https://legislation.govt.nz/act/public/2005/82/en/latest/LMS1449603)) adds a national-interest risk assessment.
  - Commentary says the farmland and residential tests and the advertising rules are essentially unchanged ([Russell McVeagh](https://www.russellmcveagh.com/insights-news/new-zealand-moves-to-streamline-the-overseas-investment-regime-overseas-investment-bill-opens-for-submissions/)).
  - Commencement is reportedly 6 Mar 2026, by Order in Council (unconfirmed).

### 2. Building on rural land

- **Resource Management Act 1991:** District plans classify a dwelling in a rural zone as permitted, controlled, restricted-discretionary, discretionary or non-complying. Classification usually depends on lot size and density (e.g. one dwelling per X ha). A breach needs **resource consent** from the district council (general framework; no council plan fetched).
- **RMA replacement**
  - The **Planning Act 2026** and **Natural Environment Act 2026** were introduced on 9 Dec 2025, passed third reading on 22 Sep 2026, and received Royal assent on 30 Sep 2026 ([Wikipedia: Planning Act 2026](https://en.wikipedia.org/wiki/Planning_Act_2026); [Wikipedia: RMA](https://en.wikipedia.org/wiki/Resource_Management_Act_1991)).
  - They are **expected to take full effect around 2029**, with RMA plans applying in the meantime.
  - The new system brings standardised zones and national standards, and consolidates more than 100 plans into 17 regional combined plans.
  - Secondary sources only; verify on legislation.govt.nz, which blocked fetches.
- **National Planning Standards 2019:** These standardise zone names, such as General Rural Zone, Rural Production Zone, Rural Lifestyle Zone and Settlement Zone (unconfirmed; no fetch).
- **NPS for Highly Productive Land 2022:** In force from 17 Oct 2022. It restricts subdivision and urban/rural-lifestyle use of LUC 1–3 land. The government signalled amendments in 2024–25, including removing LUC 3. Current status unconfirmed; environment.govt.nz fetch was empty.
- **Building Act 2004:** A building consent from the council (BCA) is needed for a new dwelling, and for a septic system under Building Code clause G13 (general; unconfirmed fetch).
- **Granny flats:** Under the Building and Resource Management (Small Stand-alone Dwellings) Amendment, stand-alone dwellings of **up to 70 m²** can be built **without building consent** if conditions are met (e.g. licensed building practitioners, council notification). An accompanying National Environmental Standard covers the resource-consent side. These were reportedly in force from **15 Jan 2026** ([Wikipedia: Granny flat](https://en.wikipedia.org/wiki/Granny_flat), citing a 1News article of 15 Jan 2026). The official building.govt.nz page was blocked, so the exact conditions and whether rural zones are covered are unconfirmed.

### 3. Off-grid

- **Legality:** Off-grid living is legal, with no grid-connection obligation (unconfirmed explicitly).
- **Domestic water take:** RMA **s14(3)(b)** allows taking water for an individual's reasonable domestic needs and animals' drinking water, provided there is no adverse effect. Regional plans add permitted-activity volume limits, which vary by region (e.g. a few m³/day). Bore drilling usually needs regional consent or must meet permitted-activity rules (unconfirmed; legislation.govt.nz blocked).
- **Rainwater tanks:** Common on rural properties. Water Services Act 2021 obligations (Taumata Arowai) generally exclude single-household self-supplies (unconfirmed).
- **On-site wastewater:** Regulated by **regional council plans** (permitted activity or discharge consent) plus a **building consent** under G13/AS/NZS 1547:2012 (unconfirmed; no fetch).

### 4. Zoning/plan data

- **LINZ Data Service (LDS)**
  - **NZ Primary Parcels** is **CC BY 4.0**, commercial use allowed, last updated 24 Oct 2026.
  - Fields: `appellation`, `parcel_intent`, `titles` (e.g. "NA40D/23"), `survey_area`, `calc_area`, `land_district` ([LDS layer 50823](https://data.linz.govt.nz/layer/50823-nz-primary-parcels/)).
  - LDS offers WFS/WMTS with a free API key after login (the key requirement was not confirmed on the fetched page).
  - Titles with owner names are a restricted dataset (unconfirmed).
- **Zoning:** No national zoning dataset was found.
  - District plans are per council, often ePlan or ArcGIS open-data portals.
  - The new Planning Act's standardised zones may eventually make a national layer feasible; this is speculative.
- **Valuation category:** "Residential" or "lifestyle" on the District Valuation Roll affects OIA treatment ([LINZ](https://www.linz.govt.nz/node/14059)).

### 5. Building code

- The NZ Building Code (Schedule 1 to the Building Regulations 1992), with its Acceptable Solutions and Verification Methods, is free from MBIE at building.govt.nz.
- NZS 3604 (timber-framed buildings) is commonly referenced.
- No fetch succeeded, so these points are unconfirmed.

### 6. Land registry & units

- **System:** Torrens system under the Land Transfer Act 2017, run by LINZ through **Landonline**.
- **Identifiers:** Each property has a **Record of Title**, e.g. `NA40D/23` or newer numeric IDs. Parcels carry an appellation such as "Lot 2 DP 12345" ([LDS parcels](https://data.linz.govt.nz/layer/50823-nz-primary-parcels/)).
- **Title copy fees:** Low, roughly NZ$10–30 through LINZ or brokers (unconfirmed; LINZ fee page 404).
- **Units:** m² and ha; acres are colloquial.

---

## Japan

### 1. Foreign ownership

- **General rule:** No general restriction stops foreigners owning land (well established; no single primary source fetched).
- **Important Land Use Act (重要土地等調査法, 令和3年法律第84号):** Fully in force from **20 Sep 2022** ([Cabinet Office](https://www.cao.go.jp/tochi-chosa/index.html)).
  - **注視区域 (monitored zones):** About 1,000 m around defence and other important facilities, plus border islands. The government can investigate land use there.
  - **特別注視区域 (special zones):** Prior **notification** is required for transfers of **200 m² or more** ([CAO leaflet](https://www.cao.go.jp/tochi-chosa/doc/leaflet.pdf); [Mie Pref.](https://www.pref.mie.lg.jp/SHIGEN/HP/m0008700076.htm)).
  - 399 sites in 33 prefectures were designated as of April 2025 ([Chiba Pref.](https://www.pref.chiba.lg.jp/seisaku/sonohoka/tochihou.html)).
  - Notification forms were revised on 1 Apr 2026.
- **2026 developments**
  - A panel on 2 Oct 2026 proposed a **permission system** for transfers near sensitive facilities and on uninhabited border islands. It would apply to Japanese and foreign buyers alike, with foreign-government-linked buyers denied in principle. A bill was planned for the extraordinary Diet session from 5 Nov 2026 ([Akita Sakigake / Kyodo](https://www.sakigake.jp/news/article/20261002CO0124/)). The bill is not yet law.
  - The **Ministry of Justice is amending the Real Property Registration Rules** to collect the new owner's **nationality** on ownership-transfer applications, from within FY2026 ([MOJ press conference, Dec 2025](https://www.moj.go.jp/hisho/kouhou/hisho08_00679.html); [Cabinet Secretariat package](https://www.cas.go.jp/jp/seisaku/symbiotic_society/pdf/gaikokujinniyorufudousanshutokunojittaihaaku.pdf)). The exact start date is unconfirmed.
- **Farmland (農地法 Article 3)**
  - Buying farmland requires **permission from the municipal agricultural committee (農業委員会)**.
  - The buyer must farm all of the land efficiently, work on it constantly, and fit with the local area.
  - The **minimum-area requirement (下限面積, typically 50 a and often lowered locally, e.g. 10 a) was abolished on 1 Apr 2023**. The change came from Act No. 56 of 2022, amending 農地法 3条2項5号 ([Funabashi City](https://www.city.funabashi.lg.jp/jigyou/nousuisan/003/p001320.html); [Kitakyushu City](https://www.city.kitakyushu.lg.jp/nougyou/20000024.html); [Hiroshima City](https://www.city.hiroshima.lg.jp/soshiki/343/4935.html)).
  - MLIT's "農地付き空き家" (vacant house with farmland) guide was updated in Oct 2024 for this change ([MLIT](https://www.mlit.go.jp/report/press/totikensangyo02_hh_000162.html)). This matters for homestead buyers.
  - Nationality is not a criterion, but visa status and actual farming are scrutinised (unconfirmed).
- **Large transactions:** Under the National Land Use Planning Act, transactions of **5,000 m² or more** in Urbanization Control Areas need post-contract notification ([Wikipedia JA: 市街化調整区域](https://ja.wikipedia.org/wiki/市街化調整区域)). Outside city planning areas the threshold is reportedly 10,000 m² (unconfirmed).
- **Forest land:** New owners of forest land must notify the municipality under the Forest Act (unconfirmed).

### 2. Building on rural land

- **City Planning Act**
  - Land falls into one of four types:
    - **市街化区域** (urbanization promotion area)
    - **市街化調整区域** (urbanization control area)
    - 非線引き都市計画区域 (non-divided city planning area)
    - **都市計画区域外** (outside city planning areas)
  - In **Urbanization Control Areas**, development and new building are suppressed in principle. A prefectural **development permit (開発許可)** is needed regardless of size, with exceptions such as farmers' houses and certain agricultural facilities. These areas cover about 10.3% of Japan, and Kagawa abolished the division in 2004 ([Wikipedia JA](https://ja.wikipedia.org/wiki/市街化調整区域)).
  - Areas outside city planning areas are generally the most permissive for a rural house.
- **Farmland conversion (農地転用, 農地法 Articles 4/5)**
  - Permission comes from the prefectural governor or a designated municipality.
  - Land in an **agricultural promotion area (農用地区域, under 農振法)** cannot in principle be converted. It must first be **excluded from the zone (農振除外)**.
  - Class 1 farmland is in principle not permitted; Class 2 and 3 are more permissive. In 市街化区域, conversion needs only a notification.
  - The MAFF page could not be fetched (403), so these details are unconfirmed.
- **Building confirmation (建築確認, Building Standards Act):** A **2025 revision (in force 1 Apr 2025)** narrowed the "4号特例" exemption (unconfirmed; MLIT pages 404):
  - Wooden houses with **2 storeys or more than 200 m²** became "新2号" buildings. They need building confirmation **everywhere**, including outside city planning areas, with structural and energy review.
  - **Single-storey houses of 200 m² or less** ("新3号") still need confirmation only within city planning areas and similar designated areas.
  - Energy-efficiency compliance (省エネ基準適合) became mandatory for all new buildings.
  - For Havenland, this means a single-storey cabin of 200 m² or less outside city planning areas may need no 建築確認. Verify with the MLIT 改正建築基準法 pages.

### 3. Off-grid

- **Legality:** Off-grid living is legal, with no obligation to connect to the grid (unconfirmed explicitly).
- **Wells/groundwater:** There is no general national permit. Groundwater pumping is controlled in designated areas (工業用水法 / ビル用水法) and by **prefectural or municipal ordinances**. Drinking-water testing goes through the local health centre (保健所). Unconfirmed; no fetch.
- **On-site sewage (浄化槽法, Johkasou Act):** Where there is no sewer, a **combined-treatment johkasou (合併処理浄化槽)** is required. Single-treatment units have been banned for new installs since 2001. The owner must notify the prefecture on installation, take the **Article 7 inspection** after starting use and the **Article 11 annual statutory inspection**, and arrange regular maintenance and desludging. Municipal subsidies are common. The [MOE johkasou portal](https://www.env.go.jp/recycle/jokaso/) lists these topics but the fetched page did not detail them (unconfirmed).
- **Rainwater:** Collection is legal and often subsidised by municipalities (unconfirmed).

### 4. Zoning/plan data (strongest open data of the three)

- **不動産情報ライブラリ API (MLIT Real Estate Information Library)**
  - **Free API key** after application; the key goes in the `Ocp-Apim-Subscription-Key` header. Use is free, and attribution "出典：国土交通省 不動産情報ライブラリ" plus a non-guarantee notice is required ([API manual](https://www.reinfolib.mlit.go.jp/help/apiManual/); [Terms](https://www.reinfolib.mlit.go.jp/help/termsOfUse/)).
  - Output is XYZ vector tiles (PBF/GeoJSON), so calls must be made server-side because of CORS.
  - Planning endpoints: **XKT001** city planning area and **区域区分** (incl. 市街化調整区域), **XKT002** use zones (用途地域), XKT014 fire zones, XKT023 district plans.
  - Hazard endpoints: XKT026 flood, XKT027 storm surge, XKT028 tsunami, **XKT029 sediment-disaster warning areas**, XKT021 landslide prevention, XKT022 steep-slope collapse areas, XKT025 liquefaction, XKT020 large fill sites, XKT016 disaster-danger zones.
  - Price endpoints: XPT002 land prices, XIT001 transaction prices.
- **都市計画決定GISデータ (MLIT):** Free, FY2025 data, in Shapefile, GeoJSON and CityGML. Coverage is nationwide but municipalities are missing where they have no GIS data or cannot publish it. Download requires agreeing to the terms; it is not a named open licence and is not authoritative for permits ([MLIT](https://www.mlit.go.jp/toshi/tosiko/toshi_tosiko_tk_000087.html)).
- **国土数値情報 (National Land Numerical Information):** Includes the A29 use-zone dataset v2.1 (FY2019) in GML/Shapefile on JGD2011. Download-site terms plus municipal conditions apply, and v1.0 is non-commercial ([KSJ A29](https://nlftp.mlit.go.jp/ksj/gml/datalist/KsjTmplt-A29-v2_1.html)). Other KSJ layers (e.g. agricultural promotion areas) are reportedly available (unconfirmed).
- **登記所備付地図データ (MOJ cadastral map):** Free via **G空間情報センター** (login required) in **地図XML**. The Digital Agency provides a converter. Snapshots exist for Feb 2025 and Feb 2026, the latter released 15 Apr 2026; the next update is around spring 2027 and then yearly ([MOJ](https://www.moj.go.jp/MINJI/minji05_00494.html)). Terms of use must be accepted. Some sheets use arbitrary local coordinates rather than public coordinates (unconfirmed).
- **PLATEAU (MLIT 3D city models):** Open data for cities nationwide, in CityGML. It is city-focused, so rural coverage is limited ([PLATEAU](https://www.mlit.go.jp/plateau/)).

### 5. Building code

- The Building Standards Act (建築基準法, 昭和25年法律第201号) and its Enforcement Order are free on **e-Gov 法令検索**, which also has a free law API (law ID `325AC0000000201`; URL pattern `laws.e-gov.go.jp/law/325AC0000000201`; not fetched).
- The Wikipedia JA article explains the confirmation, inspection and 検査済証 flow ([建築確認](https://ja.wikipedia.org/wiki/建築確認)).

### 6. Land registry & units

- **Registry:** 不動産登記 is run by the Legal Affairs Bureaus (法務局). Parcels are identified by **地番 (lot number)**, which differs from the 住居表示 street address, so geocoding needs a 地番 lookup.
- **Online registry copies** through the [登記情報提供サービス](https://www1.touki.or.jp/service/index.html):

  | Item | Fee |
  |---|---|
  | 全部事項 (full record) | **¥330** |
  | 所有者事項 (owner only) | ¥140 |
  | 地図 (map) | ¥360 |
  | 図面 (plans) | ¥360 |

  These are current figures, so the ¥331 in the brief is outdated. Certified certificates (登記事項証明書) cost more (not fetched).
- **Units:** Official measurements are m², with a (アール, 100 m²) and ha used for farmland. Traditional units are still common in listings (standard conversions; legal basis unconfirmed):
  - **1 坪 (tsubo)** = 400/121 m² ≈ 3.306 m², used for houses and residential land.
  - **1 反 (tan)** = 300 坪 ≈ 991.7 m².
  - **1 町 (chō)** = 10 反 ≈ 0.99 ha, used for farmland.

---

# Costa Rica, Brazil, and restricted-ownership Asia (Thailand, Philippines, Indonesia, Vietnam)

Research date: 2026-10-26. Labels used below: **[primary]** means a statute, gazette or government site. **[secondary]** means a law firm, press or academic source. **unconfirmed** means no source was found or it was not checked in this pass. The shared web-search budget ran out before the Asian section was finished, so several Asian items rest on secondary sources only.

---

## Costa Rica

### 1. Foreign ownership

- **General rule: same rights as citizens.** Constitution Art. 19 gives foreigners the same individual and social rights and duties as Costa Ricans, with only the exceptions set by the Constitution and laws ([Constitución, transcription at diputados.gob.mx](https://www.diputados.gob.mx/bibliot/publica/public/paises/crconst.htm); [TSE Revista de Derecho Electoral analysis](https://tse.go.cr/revista/art/40/blanco_gamboa.pdf)) [primary transcription, secondary analysis]. Foreigners can hold titled (inscribed) rural land outright.
- **Maritime Terrestrial Zone (ZMT, Ley 6043).** Art. 47 bars concessions to:
  - foreigners who have not lived in the country for at least 5 years;
  - companies with bearer shares, or domiciled abroad;
  - entities in which foreigners hold more than 50% of the capital.

  Transfers of concession shares to foreigners are void ([ICT legal opinions quoting Art. 47](https://www.ict.go.cr/en/documents/asesoria-legal-1/tesauros/3118-al-a-0767-2024/file.html), [ICT AL-1427-2022](https://www.ict.go.cr/en/documents/asesoria-legal-1/tesauros/3096-al-1427-2022/file.html)) [primary, ICT]. The regulation (Art. 25) asks for 5 years' *continuous* residence, certified by Migración, and numbers some clauses differently from the law (same ICT sources).
  - The 200 m zone split (first 50 m public zone, next 150 m restricted/concession zone) is from Ley 6043 Arts. 9–11. The text was **not fetched in this pass**; confirm it in SCIJ.
- **Border strip (2 km).** Ley de Tierras y Colonización 2825, Art. 7(f) declares a 2,000 m strip along the Nicaragua and Panama borders inalienable. It cannot be acquired by possession, except land already under legitimate title. INDER administers it, and use is by concession ([MAG reform of the border-strip concession regulation](https://www.mag.go.cr/acerca_del_mag/estructura/oficinas/Legal/Reforma-Reglamento-otorgamiento-concesiones-franjas-fronterizas.pdf)) [primary]. Bills to shrink the strip ([exp. 16.347](https://proyectos.conare.ac.cr/asamblea/16347.htm)) have unknown status (**unconfirmed**).
- **INDER-titled land.** Collective-assignment titles carry a permanent "propiedad social indivisible" limitation (Ley INDER 9036, Art. 71). Documents presented without INDER's prior-authorization endorsement are absolutely null ([Registro Nacional circular 23-12](https://rnpdigital.com/bienes_inmuebles/documentos/bi_normativa/bi_circulares_criterios/23-12.pdf)) [primary]. The holding periods and sale limits for individual INDER parcels (Art. 67?) are **unconfirmed**.
- **App implication:** Havenland can flag "ZMT (200 m from high tide)", "border strip (2 km)" and "INDER title restriction (check registry annotations)". These are geometric or registry flags, not a ban on foreign ownership.

### 2. Building on rural land

- **Planning law and plan coverage.** The Ley de Planificación Urbana 4240 lets cantons adopt a *plan regulador*. Where a canton has none, INVU regulations apply as a fallback ([INVU Manual de Planes Reguladores](https://www.invu.go.cr/documents/20181/32857/Manual+de+Planes+Reguladores+como+Instrumento+de+Ordenamiento+Territorial)) [primary].
  - Per INVU statistics (May 2026), 40 cantons have no plan regulador at all ([Observador.cr](https://observador.cr/cuarenta-cantones-carecen-de-un-plan-regulador-en-costa-rica/)) [secondary].
  - Only 21 of 82 cantons have a plan covering their whole territory, and 22 more have partial plans ([Ambientico, UNA](https://www.ambientico.una.ac.cr/wp-content/uploads/tainacan-items/5/38203/art9_3010-22Ambientico_282_dig.pdf)) [secondary, academic].
  - The CGR found Talamanca issued 1,426 building permits without a plan and without applying INVU rules as a fallback ([Delfino, 2025](https://delfino.cr/2025/07/municipalidad-de-talamanca-otorgo-en-dos-anos-mas-de-1400-permisos-de-construccion-sin-un-plan-regulador-vigente-alerta-cgr)) [secondary].
- **Permit sequence (typical municipal checklist):**
  - *certificado de uso de suelo conforme*;
  - municipal *alineamiento*;
  - ICE electrical capacity letter;
  - construction plans registered with CFIA through the **APC** platform for works over 36 m², or a sketch for smaller works.

  Example: [Municipalidad de Buenos Aires requirements](https://munibuenosaires.go.cr/wp-content/uploads/2024/03/Requisitos_PC.pdf) [primary]. CFIA launched APC-Requisitos on 22 Feb 2019 ([Delfino](https://delfino.cr/2022/03/el-apc-requisitos-una-modernizacion-de-tramites-para-el-dinamismo-del-pais)) [secondary]. The municipal review only checks that the listed documents are present and match the property, using the Registro Nacional ([Nicoya oficio, 2026](https://observador.cr/wp-content/uploads/2026/07/MN-DPTSA-CCOP-OFI-086-03-2026-En-respuesta-a-oficio-DPUD-10-2026-1.doc-1.pdf)) [primary].
- **SETENA environmental viability.** Municipalities commonly require SETENA viability before a permit ([Ambientico](https://www.ambientico.una.ac.cr/wp-content/uploads/tainacan-items/5/42582/Ambientico_290_Art_06.pdf)) [secondary]. The new regulation is Decreto 43898-MINAE-S-MOPT-MAG-MEIC ([UNEP LEAP / FAOLEX](https://leap.unep.org/en/countries/cr/national-legislation/decreto-ejecutivo-no-43898-minae-s-mopt-mag-meic-reglamento-de)). It reportedly raised the low-impact threshold from 500 to 1,000 m² ([Semanario Universidad](https://semanariouniversidad.com/?p=292031)) [secondary], and the Sala Constitucional admitted a challenge against parts of it.
  - Whether a single-family house is exempt, and which form applies (D1 or D2), is **unconfirmed**.
- **Forest and water setbacks (Ley Forestal 7575, Art. 33).** Protection areas are:
  - 100 m radius around permanent springs;
  - 15 m (rural) or 10 m (urban) on each bank of rivers and streams on flat ground, and 50 m on hilly ground;
  - 50 m around natural lakes and state reservoirs.

  No tree cutting or works are allowed in these areas, on public or private land ([Fiscalía/PGR guide](https://ministeriopublico.poder-judicial.go.cr/images/ambiental/PGR-PPDA.pdf); [PGR dictamen 2017](https://www.pgrweb.go.cr/DOCS/DICTAMENES/1/P/D/2010-2019/2015-2019/2017/1254F6.HTML)) [primary]. A bill to shrink spring zones (exp. 23.511: a 30 m square plus a 200 m upstream semicircle) is pending, status **unconfirmed** ([Semanario Universidad](https://semanariouniversidad.com/pais/proyecto-del-pln-reduce-areas-de-proteccion-de-nacientes-y-presenta-riesgos-ambientales-advierte-servicios-tecnicos-de-la-asamblea/)). **Good fit for Havenland's buffer rendering.**
- **Minimum lot size on agricultural land** (Ley 7779, Suelos, or the INVU Reglamento de Fraccionamiento y Urbanizaciones, [INVU illustrated version](https://www.invu.go.cr/documents/20181/32857/Reglamento+Ilustrado+de+Fraccionamiento+y+Urbanizaciones)): **unconfirmed**. No figure was found.
- **Visado of the plano catastrado:** the visado step is known practice, but no authoritative text was fetched (**unconfirmed**).

### 3. Off-grid

- **Wells.**
  - A drilled well needs a drilling permit approved by the Dirección de Agua (DA), requested by the registered owner. SENARA assigns the well number and issues a binding technical opinion within 10 working days.
  - The drilling permit does **not** give water rights. A separate concession is needed ([DA, Rol de la Dirección de Agua](https://da.go.cr/wp-content/uploads/2018/08/Rol-de-la-Direcci%C3%B3n-de-Agua.pdf); [Decreto 30387-MAG-MINAE, perforación y amnistía](https://da.go.cr/wp-content/uploads/2016/06/Decreto-de-Perforaci%c3%b3n-y-Anmist%c3%ada-de-Pozos-DE-30387-MAG-MINAE.pdf); [DA draft decree on drilling, 2020](https://da.go.cr/wp-content/uploads/2020/10/DE_Consulta-Publica_Perforacion-Pozos.pdf)) [primary].
  - Hand-dug domestic wells are exempt from the concession but must be registered. Sources disagree on the depth threshold (under 10 m vs under 20 m), so this is **unconfirmed**. Ley de Aguas 276 is the base law.
- **Rainwater:** no specific national rainwater-harvesting regulation was found (**unconfirmed**). Note that **Ley 9590 is *not* a rainwater law.** It reforms Ley Forestal Art. 18 bis to allow drinking-water intakes inside state natural heritage land ([DA, Ley 9590](https://da.go.cr/wp-content/uploads/2016/06/Ley-9590-Ley-de-Patrimonio-Natural-toma-de-agua.pdf)) [primary].
- **Septic and wastewater.** Decreto 42075-S-MINAE (published 2020) regulates discharge of treated ordinary wastewater into the subsoil through drain fields ([DA PDF](https://da.go.cr/wp-content/uploads/2016/06/Decreto-42075-S-MINAE.-Reglamento-para-la-disposici%C3%B3n-al-subsuelo-de-AROT.pdf)) [primary]. About 70% of the population uses septic tanks (Decreto 36160-S, cited in [BINASSS](https://www.binasss.sa.cr/opac-ms/media/digitales/Declaratoria%20de%20inter%c3%a9s%20nacional%20de%20los%20sistemas%20de%20tratamiento%20de%20lodos%20provenientes%20de%20tanques%20s%c3%a9pticos.pdf)). Sizing and percolation-test rules were not retrieved (**unconfirmed**). The CFIA Código de Instalaciones Hidráulicas y Sanitarias was not checked.
- **Grid and distributed generation.** Ley 10086 (8 Dec 2021, published Jan 2022) promotes distributed renewable energy resources: self-generation, storage, EV charging, and sale of surplus to ICE or the distributors ([coopeguanacaste PDF of Ley 10086](https://coopeguanacaste.com/wp-content/uploads/2023/11/ley_10086_compressed.pdf); [UNEP LEAP](https://leap.unep.org/en/countries/cr/national-legislation/ley-10086-del-8-de-diciembre-del-2021-promocion-y-regulacion-de)). It is regulated by Decreto 43879-MINAE (2023), which repealed 39220-MINAE ([UNEP LEAP](https://leap.unep.org/en/countries/cr/national-legislation/decreto-ejecutivo-ndeg-43879-minae-reglamento-la-ley-de-promocion)). The Sala IV ordered ARESEP to set tariffs ([Observador](https://observador.cr/sala-iv-da-dos-meses-al-regulador-general-para-fijar-tarifas-de-generacion-distribuida-de-energia-renovable/)) [secondary]. Fully off-grid systems are not addressed in these sources.

### 4. Zoning/plan data

- **SNIT (snitcr.go.cr)** is the national geoportal, created by Decreto 37773-JP-H-MINAE-MICITT. It publishes **WMS, WFS and WMTS** through IDECORI nodes of three types: RNP-IGN, institutional, and municipal. Not every node offers all three protocols. Projections are EPSG:8908 (CR-SIRGAS/CRTM05), EPSG:5367 and EPSG:4326 ([SNIT OGC services guide](https://snitcr.go.cr/pdfs/tutoriales_presentaciones/SECCION%20SERVICIOS%20OGC%20DEL%20SNIT.pdf); [QGIS connection guide](https://snitcr.go.cr/pdfs/tutoriales_presentaciones/CONEXION%20DE%20LOS%20SERVICIOS%20OGC%20DESDE%20QGIS.pdf); [metadata catalogue](https://www.snitcr.go.cr/pdfs/tutoriales_presentaciones/CATALOGO%20DE%20METADATOS%20GEOGRAFICOS.pdf)) [primary]. **Best open source for CR.**
- **Cadastre layers:** the Registro Inmobiliario publishes cadastral WMS (Zona 1, Zona 2, public roads) through SNIT, according to the community [SIRI CR QGIS plugin](https://plugins.qgis.org/plugins/consulta_siri/) [secondary]. Confirm the endpoint and licence on SNIT itself.
- **Plan regulador maps** are per canton, and some are on municipal open-data portals (e.g. [Santa Ana](https://datosabiertos.santaana.go.cr/dataset/2e3474cc-06b9-40dd-955e-535b1ea48bcb/resource/04e0f1a4-92dc-4343-9ea8-38016c2efddf/download/plan-regulador.pdf)). No national zoning API exists. Some municipal SNIT nodes may carry zoning (**unconfirmed**).

### 5. Building code

- **Reglamento de Construcciones (INVU 2018)** is in force: Alcance 62, La Gaceta 54 (22 Mar 2018), with a fe de erratas in May 2018 and amendments in Aug 2018. It replaced the 1983 regulation ([INVU Junta Directiva 2022](https://www.invu.go.cr/documents/20181/445769/M-SJD-018-2022+%286540%29.pdf)) [primary].
- **Código Sísmico de Costa Rica 2010, Revisión 2014 (CFIA)** remains the code in force. The CFIA assembly approved the final text of a **CSCR 2025** in Nov 2025, and it is in editing ([Delfino, Sep 2026](https://delfino.cr/2026/09/expertos-seguridad-sismica-de-costa-rica-depende-del-cumplimiento-del-codigo-y-la-calidad-de-las-construcciones)) [secondary]. Its effective date is **unconfirmed**.
- Whether the CSCR and CFIA codes are free to download was not checked (**unconfirmed**).

### 6. Land registry & units

- **Registro Nacional (rnpdigital.com):**
  - offers a "Sistema de Certificaciones y Consultas Gratuitas" (login required);
  - property images go back to 1867;
  - lookup uses province number plus finca number ([RN communiqué 2023](https://rnpdigital.com/noticias/comunicados/2023/25%20Certificacion%20de%20tomos%2005-07-2023.pdf); [RN service guide 2025](https://rnpdigital.com/centroinforegistral/registros/inmobiliario/GuiasCalificacion/Guia-de-Servicios-Inmobiliario-Registral-2025.pdf)) [primary].
- Identifiers are the **finca (folio real) number** and the **plano catastrado** number. A sale by public deed needs an inscribed finca ([eRegulations CR](https://costarica.eregulations.org/menu/24?l=es)) [primary, UNCTAD/government].
- **Units:** m² and hectares are official. The colloquial **manzana** (≈0.7 ha) has no official source in this pass (**unconfirmed**).

---

## Brazil

### 1. Foreign ownership

- **Lei 5.709/1971 + Decreto 74.965/1974** ([Lei 5.709, Planalto](https://www.planalto.gov.br/ccivil_03/LEIS/L5709.htm); [Decreto 74.965](https://www.planalto.gov.br/ccivil_03/decreto/1970-1979/d74965.htm)) [primary]:
  - **Who is covered (Art. 1):** resident foreigners and foreign companies authorized in Brazil. **§1** extends the regime to Brazilian companies whose majority capital is held by foreigners living or based abroad. **§2** was amended by Lei 13.986/2020 to exempt legitimate succession, security interests and transaction settlements.
  - **Individual limits (Art. 3):** an individual foreigner may hold at most **50 MEI** (módulos de exploração indefinida). Up to **3 MEI** is free with no authorization. Between 3 and 50 MEI, the Executive sets the rules: INCRA authorization, per the decree.
  - **Security areas (Art. 7):** acquisition in areas indispensable to national security needs prior assent (now the Conselho de Defesa Nacional).
  - **Municipal caps (Art. 12):** foreign-held rural land may not exceed **¼ (25%)** of a municipality's area. People of one nationality may hold at most 40% of that cap, which is **10%** of the municipality. Exempt from the cap: lots under 3 MEI, and buyers with a Brazilian spouse (community property) or Brazilian child.
- **AGU Parecer LA-01/2010** (19 Aug 2010, DOU 23 Aug 2010 per some sources; dates differ) reversed earlier AGU opinions. Brazilian companies under foreign control are again subject to Lei 5.709, and the limits extend to leases. It binds the federal administration, including INCRA ([Câmara CAPADR sub-committee report](https://www2.camara.leg.br/atividade-legislativa/comissoes/comissoes-permanentes/capadr/subcomissoes/subcomissoes-extintas/subestra/subestra-relatorio-aprovado); [FGV Direito SP comparative study](https://direitosp.fgv.br/sites/default/files/arquivos/as-regras-para-aquisicao-de-imoveis-rurais-por-estrangeiros-no-direito-comparado.pdf)) [secondary]. Related STF cases are ACO 2.463 and ADPF 342 ([Migalhas](https://www.migalhas.com.br/quentes/340848/moraes-adia-discussao-sobre-compra-de-terras-por-estrangeiros)). Their outcomes are **unconfirmed**.
- **Corporate acquisitions over 100 modules** need Congressional authorization (Lei 8.629/1993, cited in an [INCRA technical note via Poder360](https://static.poder360.com.br/2024/01/Nota-Tecnica-Incra-Eldorado.pdf)) [primary document, secondary host].
- **Border strip (Lei 6.634/1979):**
  - the 150 km strip along land borders is an area indispensable to national security;
  - certain acts there need prior assent of the (now) Conselho de Defesa Nacional; for foreigners buying rural land, under the Decreto 85.064/1980 regulation;
  - §4 of Art. 2 (added by Lei 14.004/2020, after a veto was overridden) makes notaries and registrars require proof of assent, with fines up to 10% of the deal value ([Lei 6.634, Planalto](https://www.planalto.gov.br/ccivil_03/leis/l6634.htm); [Câmara consolidated text](https://www2.camara.leg.br/legin/fed/lei/1970-1979/lei-6634-2-maio-1979-365762-normaatualizada-pl.html)) [primary].
- **PL 2963/2019** (Sen. Irajá) would liberalize the rules: up to 15 fiscal modules without authorization, a 25% municipal cap kept, CDN assent for the Amazon and border areas, and repeal of Lei 5.709.
  - **Senate:** approved 15 Dec 2020 and sent to the Câmara 22 Dec 2020 (Ofício SF 839/2020) ([Senado, matéria 136853](https://www25.senado.leg.br/web/atividade/materias/-/materia/136853); [Agência Senado](https://www12.senado.leg.br/noticias/materias/2020/12/15/aprovado-projeto-que-regulamenta-a-aquisicao-de-terras-por-estrangeiros)) [primary].
  - **Câmara:** still pending as of April 2025 ([TV Senado, Apr 2025](https://www12.senado.leg.br/tv/programas/argumento/2025/04/compra-de-terras-por-estrangeiros-pode-estimular-a-agricultura-brasileira-afirma-senador-iraja)) [primary]. **Any Câmara vote after April 2025 is unconfirmed**, but nothing was found suggesting it passed.

### 2. Building on rural land

- **Minimum subdivision (FMP).** The *fração mínima de parcelamento* is the smallest area into which a rural property may be split. It is set per municipality, along with the fiscal module, in INCRA **Instrução Especial 5/2022, Annex IV**. That instruction lowered the FMP in 1,885 municipalities and switched to IBGE immediate geographic regions ([IE INCRA 5/2022 via Lex](https://www.lex.com.br/instrucao-especial-incra-no-5-de-29-de-julho-de-2022/); [FPA summary](https://fpagropecuaria.org.br/2022/11/23/reclassificacao-de-imoveis-rurais)) [primary text / secondary summary]. Values can be looked up in INCRA's "Consulta de Índices Básicos" and are printed on every CCIR ([IRIB](https://www.irib.org.br/?p=64994)). **A per-municipality table (FMP and fiscal module in ha) is ideal adapter data**, but whether a bulk machine-readable version exists is **unconfirmed**.
- **Código Florestal (Lei 12.651/2012)** ([Planalto](https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2012/lei/l12651.htm)) [primary]:
  - **APP strips (Art. 4 I):** along perennial and intermittent streams, measured from the edge of the regular channel. Widths run from 30 m (narrowest streams) up to 500 m (rivers over 600 m wide). The full ladder, from the statute, is 30, 50, 100, 200 and 500 m for streams under 10 m, 10–50 m, 50–200 m, 200–600 m and over 600 m wide; the intermediate tiers were not re-quoted in this pass.
  - **Springs (Art. 4 IV):** 50 m radius.
  - **Slopes (Art. 4 V):** slopes steeper than 45° are APP.
  - **Reserva Legal (Art. 12):** 80% in forest within the Legal Amazon, 35% in cerrado there, 20% in campos gerais there, and **20% elsewhere**.
  - **CAR (Art. 29 §3):** registration is mandatory for all rural properties and possessions, with no deadline.
- **Building permit (alvará):** there is no national rule. It depends on each municipality's código de obras.
  - Example: São José dos Campos (SP) has a 2026 rural-alvará manual requiring at least 20,000 m² (or an annotated matrícula), plus the matrícula, **CAR and CCIR** for the plot, and legal access ([SJC manual alvará rural 2026](https://www.sjc.sp.gov.br/media/rcsblhyn/manual-alvar%C3%A1-rural-2026-rev00.pdf)) [primary].
  - Other municipalities require an alvará for all construction, rural included (e.g. [Dois Vizinhos PR law](https://doisvizinhos.pr.gov.br/uploads/5378/anexos/ato_25241.pdf)) [primary].
  - **Practical takeaway:** many rural municipalities in practice issue nothing outside the urban perimeter. That claim has no single source, so treat it as **unconfirmed / anecdotal**.
- **Plano diretor:** mandatory for cities over 20,000 people under Estatuto da Cidade Lei 10.257/2001, Art. 41. The text was not fetched in this pass ([Planalto](https://www.planalto.gov.br/ccivil_03/leis/leis_2001/l10257.htm)), so this is **confirm**. No national API exists.

### 3. Off-grid

- **Water rights (Lei 9.433/1997)** ([Planalto](https://www.planalto.gov.br/ccivil_03/leis/l9433.htm)) [primary]:
  - **Art. 12 II:** groundwater extraction needs an *outorga*.
  - **Art. 12 §1:** no outorga for small rural settlements' needs (I) or for withdrawals deemed **insignificant** (II).
  - **Art. 2 IV:** rainwater capture and use became a national policy objective, added by **Lei 13.501/2017**.
- **Insignificant-use thresholds vary by state.**
  - **Minas Gerais**, under DN CERH-MG 76/2022: 10,000 L/day as the general rule, and **14,000 L/day for a rural tubular well**. One such well per property; it needs a prior *Autorização de Perfuração*, an online IGAM *cadastro de uso insignificante*, the well log and a 24 h pumping test ([Agência Minas](https://www.agenciaminas.mg.gov.br/news/pdf/117864.pdf); [Demarest summary](https://www.demarest.com.br/deliberacao-normativa-cerh-no-76-de-19-de-abril-de-2022/)) [primary / secondary].
  - **Mato Grosso do Sul:** CERH-MS 40 used 10 m³/day, later 600 m³/month ([IMASUL PDF](https://www.imasul.ms.gov.br/wp-content/uploads/2025/08/Resolucao-CERH-040_aguas-sub.-aprovada-1.pdf)) [primary].
  - **App implication:** a state lookup table is needed.
- **Septic:** ABNT **NBR 7229** (septic tanks, 1993) and **NBR 13969** (secondary treatment and disposal, 1997) are the reference standards. Academic sources recommend a septic tank followed by post-treatment for rural homes ([UFPel RBES](https://periodicos.ufpel.edu.br/index.php/RBES/article/view/21910/14000)) [secondary]. Whether a septic system is legally required in rural areas is set by municipal or state rules (**unconfirmed nationally**). ABNT norms are sold, not free; see §5.
- **Solar and distributed generation:** **Lei 14.300/2022** sets the legal framework for micro- and mini-generation and the net-compensation system (SCEE) ([Planalto](https://planalto.gov.br/ccivil_03/_Ato2019-2022/2022/Lei/L14300.htm)) [primary]. The Planalto page carries a "Vide MP 1.300/2025" note, so its effect on Lei 14.300 is **unconfirmed**. Fully off-grid PV with no grid connection was not found to need any authorization (**unconfirmed**).

### 4. Zoning/plan data

- **INCRA Acervo Fundiário / SIGEF (certified parcels).**
  - Data is free, with "access to data is free" stated ([gov.br service page](https://www.gov.br/pt-br/servicos/obter-coordenadas-e-baixar-os-arquivos-dos-imoveis-ruras-certificados)) [primary].
  - Viewer: [acervofundiario.incra.gov.br](http://acervofundiario.incra.gov.br/acervo/acv.php).
  - Shapefile export by layer and state, or all of Brazil: [certificacao.incra.gov.br/csv_shp/export_shp.py](https://certificacao.incra.gov.br/csv_shp/export_shp.py).
  - Covers SIGEF (since 2013) and legacy SNCI parcels. The viewer is built on i3Geo ([2013 INCRA presentation, Câmara](https://www2.camara.leg.br/atividade-legislativa/comissoes/comissoes-permanentes/capadr/apresentacoes-em-eventos/audiencias-publicas-2013/copy_of_audiencia-publica-04-de-junho-de-2013-incra)).
  - A public **WMS/WFS endpoint is unconfirmed**. Try the INDE catalogue ([INDE QGIS plugin](https://plugins.qgis.org/plugins/inde/)).
- **SICAR / CAR (self-declared property boundaries, APP, Reserva Legal):**
  - downloadable by state at consultapublica.car.gov.br/publico/estados/downloads, behind a captcha;
  - no licence stated ([source.coop README](https://data.source.coop/tristangruppwri/cadastral/brazil-car-area-imovel/README.md)) [secondary];
  - about 7.2 M properties as of Oct 2023; geometries are self-declared and often overlap ([UFU Rev. Bras. Cartografia](https://seer.ufu.br/index.php/revistabrasileiracartografia/article/download/78527/42456/379090)) [secondary].
  - **Licence ambiguity needs checking before use.**
- **Plano diretor / zoning:** per municipality, with no national API.

### 5. Building code

- **No national building code.** Construction is governed by municipal *códigos de obras* plus ABNT NBR standards (e.g. **NBR 15575**, the residential performance standard, which sets outcomes rather than prescribing materials ([IPT](https://escriba.ipt.br/pdf/171859.pdf))) [secondary].
- **ABNT norms are effectively mandatory.** Consumer Code Art. 39 VIII bans supplying products or services that break official norms; where none exist, ABNT norms apply ([Lei 8.078/1990, Planalto](https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm)) [primary].
- **ABNT norms are paid.** Registered Confea/Crea professionals got unlimited free access in 2024, replacing a 60-minute preview limit ([CBIC, 1 Mar 2024](https://cbic.org.br/inovacao/2024/03/01/profissionais-do-confea-crea-agora-tem-acesso-ilimitado-as-normas-da-abnt/)) [secondary].
- **Havenland should not reproduce NBR text.** It can cite norm numbers only.

### 6. Land registry & units

- **Matrícula.**
  - Kept at the local *Cartório de Registro de Imóveis*.
  - Searchable online via the ONR's **RI Digital** ([ridigital.org.br](https://www.registrodeimoveis.org.br/onr-lanca-a-nova-plataforma-ri-digital); it replaced SAEC in Oct 2024) [secondary/industry].
  - Viewing a matrícula is informational only and **paid**: by default ⅓ of the digital full-text certificate fee, under CNJ Provimento 127 ([IRIB PDF](https://www.irib.org.br/app/webroot/files/downloads/files/SEI_1257019_Provimento_127.pdf)) [primary]. Fees are set by state law.
- **CCIR (INCRA, via SNCR).**
  - Issued online only, at sncr.serpro.gov.br/ccir/emissao.
  - Issuing is free, but the certificate is only valid once the cadastral fee is paid (PIX, card or boleto). The 2026 cycle opened 19 May 2026 ([CRC-MS notice](https://crcms.org.br/?p=36475)) [secondary].
  - It shows the FMP.
- **Other identifiers:** SIGEF certification code, SNCR property code, CAR number (state-coded), NIRF/CIB (Receita; not checked).
- **Units:** hectares are official (CAR and CCIR use ha). The **alqueire** varies by region: *paulista* 2.42 ha (24,200 m²), *mineiro/goiano* 4.84 ha (48,400 m²). Values for *baiano/do norte* conflict (19.36 ha vs 9.68 ha vs 2.72 ha) ([Aegro](https://aegro.com.br/blog/hectare/)) [secondary, commercial]. **Never convert alqueire without knowing the state's variant.**

---

## Thailand

- **Ownership:** foreigners generally cannot own land (Land Code s.86). This rests on secondary sources only; the primary text was not fetched.
  - **s.96 bis exception:** up to **1 rai** for residence only, with a **≥40 M THB** investment held for a set period. Sources say 3 or 5 years, so the period is **unconfirmed**. It needs Interior Minister permission and is limited to designated areas (Bangkok, Pattaya, municipal or residential zones). It is rarely granted ([Nishimura & Asahi PDF](https://www.nishimura.com/sites/default/files/images/80317.pdf); [Legal 500 Thailand 2024](https://www.legal500.com/guides/?p=69468)) [secondary].
  - BOI-promoted companies can hold land for the promoted activity (**unconfirmed** in this pass).
- **Condos:** the 49% foreign quota per building (Condominium Act s.19 bis) is **unconfirmed** in this pass, though widely reported.
- **Leasehold:** capped at 30 years (CCC s.540). Supreme Court Decision **4655/2566 (18 Mar 2025)** voided terms beyond 30 years and pre-agreed "30+30+30" renewals ([Formichella & Sritawat](https://fosrlaw.com/2025/supreme-court-lease/)) [secondary].
- **99-year proposal:** a draft amendment to the Rights Over Leasehold Asset (Sap Ing Sith) Act B.E. 2562 would go from 30 to 99 years, excluding agricultural land. It was in public consultation in July–Sept 2025 ([The Nation, 21 Jul 2025](https://www.nationthailand.com/business/property/40052803)) [secondary]. Secondary sources say it was **still not enacted by mid-2026** (**unconfirmed**; check the Royal Gazette).
- **Items 2–6:** not researched (search budget ran out). Units: rai = 1,600 m² (**unconfirmed** here).

## Philippines

- **Ownership:** foreigners cannot own land (1987 Constitution, Art. XII §7). Exceptions are hereditary succession and §8 for former natural-born citizens ([Official Gazette](https://www.officialgazette.gov.ph/constitutions/1987-constitution/); page returned 403, not re-read) [primary, not fetched].
  - **RA 8179 (1996), §5** lets a natural-born citizen who has lost citizenship buy private land up to **5,000 m² urban or 3 ha rural** ([Lawphil RA 8179](https://lawphil.net/statutes/repacts/ra1996/ra_8179_1996.html)) [primary mirror]. BP 185's residential limits were not checked.
- **Leasehold:** **RA 12252** (signed 3 Sep 2025) amends the Investors' Lease Act (RA 7652). The maximum lease term for foreign investors on private land rises from 50+25 = 75 years to **99 years**, for investors with approved and registered investments.
  - The IRR was signed 19 Dec 2025 and took effect 4 Jan 2026 ([Baker McKenzie](https://insightplus.bakermckenzie.com/bm/projects/philippines-president-ferdinand-marcos-jr-signs-amendment-to-investors-lease-act); [PTV News](https://ptvnews.ph/foreign-investors-allowed-to-lease-lands-for-99-years-under-new-ph-law/); [Daily Tribune Dec 2025](https://tribune.net.ph/2025/12/25/foreign-firms-get-99-year-land-lease)) [secondary/state media].
  - **This is investment leasing, not private homestead leasing.**
- **Items 2–6:** not researched.

## Indonesia

- **Ownership:** Hak Milik (freehold) is for Indonesian citizens only (Basic Agrarian Law 5/1960). This was **not fetched** but is standard.
- **Hak Pakai under PP 18/2021:** foreigners with valid immigration documents may hold a house (rumah tapak) on Hak Pakai over state land, over Hak Pengelolaan (HPL), or over Hak Milik (by PPAT deed) (Arts. 69, 71) ([Hukumonline, 30 Mar 2021](https://www.hukumonline.com/klinik/a/hak-atas-tanah-dan-bangunan-bagi-orang-asing-di-indonesia-cl395/)) [secondary].
  - **Duration on state land or HPL (Art. 52(1)):** up to **30 years + 20-year extension + 30-year renewal = 80 years**.
  - **Hak Pakai over Hak Milik:** max 30 years, renewable by new deed.
  - **Art. 72** sets limits on minimum price, land area, number of parcels, and residential-only use. The figures are in ministerial rules (**unconfirmed**).
  - PP 18/2021 repealed PP 103/2015 ([UNNES journal](https://journal.unnes.ac.id/journals/jal/article/view/42431)). Official text: [JDIH Kemenko Infra](https://jdih.kemenkoinfra.go.id/en/peraturan-pemerintah-republik-indonesia-no-18-tahun-2021) [primary, not read in full].
- **Items 2–6:** not researched.

## Vietnam

- **Ownership:** all land belongs to the entire people, managed by the State (Land Law 2024). Foreign individuals cannot hold land use rights directly. This rests on the general framing in secondary sources; the statute text was **not fetched**.
- **Housing:** under the Housing Law 2023, in force 1 Aug 2024 ([Vietnam Law Magazine](https://vietnamlawmagazine.vn/new-housing-law-72275.html)) [state-affiliated], foreigners may buy housing only inside commercial housing projects outside defence and security areas. Caps are 30% of a condo building and 250 houses per ward-sized area ([Lawnet](https://lawnet.vn/en/laws/how-many-houses-can-foreigners-own-what-are-rights-of-house-owners-that-are-foreigners-in-vietnam-168151.html)) [secondary]. A term of 50 years, extendable, is reported but **unconfirmed** in this pass.
- **Not a fit for rural self-build by foreigners.**

---

## Best open data sources for Havenland adapters

| Country | Source | What | Access | Notes |
|---|---|---|---|---|
| CR | [SNIT](https://snitcr.go.cr/pdfs/tutoriales_presentaciones/SECCION%20SERVICIOS%20OGC%20DEL%20SNIT.pdf) | Cadastre (via RNP), IGN base, institutional and municipal layers | WMS / WFS / WMTS | EPSG:8908/5367/4326. Licence: check |
| CR | Ley Forestal Art. 33 + hydro layers on SNIT | River and spring buffers (15/50/100 m) | Derived | Rule-based buffers |
| BR | [INCRA Acervo Fundiário / SIGEF export](https://certificacao.incra.gov.br/csv_shp/export_shp.py) | Certified rural parcels | Free shapefile by state | WMS/WFS unconfirmed |
| BR | SICAR consultapublica.car.gov.br | CAR boundaries, APP, Reserva Legal | Shapefile by state (captcha) | Self-declared; no stated licence |
| BR | INCRA IE 5/2022 Annex IV | FMP and fiscal module per municipality | Table (PDF/HTML) | Needed for subdivision checks |
| BR | Código Florestal Arts. 4 and 12 | APP widths, RL % | Rule-based | 30–500 m; 20/35/80% |

---

# United States (short comparison)

These are the things that vary by state or county, and that the app should surface as sourced facts or "unknown".

- **Zoning.**
  - Zoning is adopted locally, and some rural counties have little or none.
  - When no zoning is found, show **unknown**, never "unrestricted".
  - No national dataset of no-zoning counties was found (**unconfirmed**).
- **Building code (IRC adoption).**
  - Adoption is state by state, and often local. ICC's Master I-Code Adoption Chart uses a number for a statewide minimum edition and "X" for adoption by one or more local jurisdictions only. ICC notes that not all jurisdictions notify it of adoptions ([ICC chart, Feb 2022](https://www.iccsafe.org/wp-content/uploads/Master-I-Code-Adoption-Chart-FEB-22.pdf); a third-party copy of a May 2026 edition is [here](https://www.mitek-us.com/wp-content/uploads/2026/05/Master-I-Code-Adoption-Chart.pdf), secondary; ICC's live page is [iccsafe.org/adoptions](https://www.iccsafe.org/adoptions), not fetched).
  - Where a state leaves adoption to localities, unincorporated rural areas may have **no residential code enforcement** (the "no-code" counties). Which counties those are is **unconfirmed**; there is no national list.
  - Example: Texas Local Government Code ch. 233 applies residential code standards to new homes in unincorporated areas of certain counties. The scope is **unconfirmed**, because the [statute page](https://statutes.capitol.texas.gov/Docs/LG/htm/LG.233.htm) did not render.
- **Septic.** EPA does not regulate single-family septic systems; states, tribes and local governments do. In most states the local health department issues construction and operating permits after a soil and site assessment. Federal programs apply only to large-capacity systems (Class V wells under UIC) or systems discharging to surface water (NPDES) ([EPA FAQ](https://www.epa.gov/septic/frequent-questions-septic-systems); [EPA voluntary guidelines](https://www.epa.gov/sites/default/files/2015-06/documents/septic_guidelines.pdf)).
- **Water rights.**
  - Western states generally follow **prior appropriation**: the first person to put water to beneficial use holds the senior right ([Cornell LII](https://www.law.cornell.edu/wex/prior_appropriation_doctrine)).
  - Eastern states follow **riparian** rights ([Cornell LII](https://www.law.cornell.edu/wex/riparian_rights)), and several states use a hybrid.
  - Havenland already groups states in `web/src/report/verify.ts`: PRIOR = AK, AZ, CO, ID, MT, NV, NM, UT, WY; MIXED = CA, KS, NE, ND, OK, OR, SD, TX, WA.
  - Groundwater is often governed by a separate doctrine.
- **Rainwater harvesting.**
  - **Colorado HB16-1005** (effective 10 Aug 2016) allows at most **two rain barrels, 110 gallons combined**, at single-family homes or multi-family buildings of up to four units. The water may be used only for outdoor, non-potable purposes on the same property ([Colorado General Assembly](https://leg.colorado.gov/bills/hb16-1005)).
  - The federal government does not regulate rainwater harvesting; states do, and there is no central up-to-date register ([PNNL-24347, 2015](https://www.pnnl.gov/main/publications/external/technical_reports/PNNL-24347.pdf)).
  - NCSL tracks state bills, but its page was not reached (**unconfirmed**).
- **Minimum dwelling size and tiny homes.**
  - IRC Appendix AQ (Appendix Q in the 2018 IRC) relaxes requirements for houses of **400 ft² or less, excluding lofts**. It applies only where a jurisdiction adopts that appendix ([ICC tiny-house model legislation](https://www.iccsafe.org/wp-content/uploads/Tiny_House_Model_Legislation.pdf); [ICC/THIA standards release](https://www.iccsafe.org/about/periodicals-and-newsroom/international-code-council-and-the-tiny-home-industry-association-initiate-standards-process-to-update-tiny-house-requirements/); for example, Austin did not adopt it: [City of Austin AMOC form](https://Austintexas.gov/sites/default/files/files/Development_Services/RES_TinyHouseRequestForModificationOrAlternateMethodOfComplianceForm.pdf)).
  - The 2024 Appendix AQ text was not checked (**unconfirmed**).
  - Local zoning often sets larger minimum floor areas.
- **Foreign ownership.**
  - The federal AFIDA is a disclosure statute, not a ban. A 2026 proposed rule would broaden its scope (secondary: [Mintz, 28 Jan 2026](https://www.mintz.com/insights-center/viewpoints/2896/2026-01-28-increasing-regulation-foreign-ownership-united-states); [UADA, Aug 2026](https://www.uaex.uada.edu/media-resources/news/2026/august/08-11-2026-ark-nalc-foreign-ownership.aspx)).
  - About **29 states** forbid or limit foreign ownership of agricultural land ([National Agricultural Law Center compilation, updated 5 Oct 2025](https://nationalaglawcenter.org/state-compilations/aglandownership/)).
- **Parcels and title.** Parcel and title data is county-run (the assessor and the recorder). Havenland already reads statewide or county parcel layers in about a dozen states (`docs/STATUS.md`).

---

*General information compiled 2026-10-26 for product planning. Not legal advice.*
