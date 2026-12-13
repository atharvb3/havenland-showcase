# More open state licence records for api/app/licences.py (researched 2026-11-07)

Detail for states checked by subagents: batchA.md (WI MN UT ID MT NC TN SC GA KY), batchB.md (AZ NM NV CA LA AR OK AL MS IA KS NE SD ND WY), batchC.md (WA OR OH MI PA NJ MD MA IN ME NH RI WV AK HI NY) in this folder.
Socrata catalog sweep (catalog_all.txt): apart from the 11 sources already used, the only new state-level dataset of licence numbers for these kinds is Vermont DFS. CKAN (catalog.data.gov, data.ca.gov, data.virginia.gov, data.ok.gov) turned up none.

## Checked myself

### Virginia DPOR: Regulant Lists (builders, real estate, architects, engineers)
- Page: https://www.dpor.virginia.gov/RegulantLists. Files: https://www.dpor.virginia.gov/sites/default/files/Records%20and%20Documents/Regulant%20List/<code>__crnt.txt (real estate: 0225{s,p,a,o}_act.txt and _inact.txt)
- Terms (quoted): "Regulant lists* are provided free of charge in electronic format." "These lists are updated to the website every 5 business days (usually on Mondays)." There is no licence for the data and no limit on commercial use (the Web Policy covers only links and logos). The files hold emails and addresses: don't keep them.
- Format: tab-delimited ASCII, with a header row. Columns: BOARD, OCCUPATION, CERTIFICATE #, INDIVIDUAL NAME, BUSINESS NAME, address fields, EXPIRATION DATE (MM/DD/YYYY), CERTIFICATION DATE, LICENSE RANK, LICENSE SPECIALTY, EMAILADDRESS.
- Licence number as printed = BOARD+OCCUPATION+CERTIFICATE (10 digits, e.g. 2705011199). Accept it with or without a dash.
- Status: "_crnt" files hold current licences only, with no status column. Real estate also has inactive files (0225*_inact), which give "on record, inactive".
- Codes per kind:
  - Builder: 2701 / 2705a Class A (4.3 MB, 30,502 rows), 2705b Class B (1.1 MB), 2705c Class C (1.5 MB), 2710 Tradesman (4.0 MB, 30,126 rows; specialty codes MELE, MPLB, MHVA, MGFC…), 2709 Residential Tradesman, 2719 water well. Leave out 2703 (temporary), 2707 / 2722 (energy analysts) and 2717 (backflow).
  - Agent: 0225s salesperson (5.6 MB, 42,801 rows), 0225p principal broker, 0225a associate broker, 0225o sole proprietor.
  - Architect: 0401 (1.0 MB, 7,710 rows). Firms are 0407 and 0405 / 0413.
  - Engineer: 0402 PE (4.2 MB).
- Last-Modified of the files: 2026-11-02.
- Live test (2026-11-07):
  - 2705011199 | Class A | spec PLB GFC | exp 04/30/2028 | (name removed)
  - 0401004770 | ARC | exp 02/29/2028 | (name removed)
  - 0225073248 | SALP | exp 05/31/2028 | (name removed)
  - 2710000379 | TRAD MHVA MGFC | exp 12/31/2026 | (name removed)

### Florida DBPR public-records extracts (builders, real estate, architects; not engineers)
- Pages: www2.myfloridalicense.com/{construction-industry,electrical-contractors,real-estate-commission,architecture-and-interior-design}/public-records/
- Terms (quoted): "Under Chapter 119, Florida Statutes, the Department of Business and Professional Regulation (DBPR) is required to make available ... any public record ... the DBPR provides copies of electronic records to the public through free download." "Although data is refreshed weekly, system maintenance may delay the updating of files." There is no limit on commercial use.
- Files (https://www2.myfloridalicense.com/sto/file_download/extracts/...), Last-Modified 2026-11-06/07:
  - CONSTRUCTIONLICENSE_1.csv: 47.4 MB, 265,202 rows; CILB (06).
  - lic08el.csv: 4.1 MB; electrical (08).
  - REALESTATE2501LICENSE_1.csv: 114.5 MB; real estate brokers and sales associates.
  - lic02ai.csv: 3.7 MB, 20,987 rows; architects and interior designers.
  - (cilb_certified.csv, 745 MB, is CE course records. Don't use it.)
- Construction and electrical layout (no header row, quoted CSV): board, occupation code, name, DBA, class, addr1-3, city, state, zip, county, licence number [12], primary status [13] (C Current / P Probation / S Suspended), secondary [14] (A Active / I Inactive), original date, effective date, expiry [17] MM/DD/YYYY, blank, renewal period, alternate lic# [20] (e.g. CBC006261).
- The real estate layout differs (quoted CSV): occupation, name, ..., licence # [11], "Current"/"Active" text statuses [12,13], expiry DD-MON-YY [16], prefixed number [17] (e.g. BK468849), employer.
- Scope: active, inactive and voluntarily inactive. Null-and-void, delinquent and involuntarily inactive are left out, so "not found" can also mean delinquent.
- Codes per kind:
  - Builder: CGC 36k, CBC 18k, CRC 7.6k, CAC/CMC (HVAC), CPC (plumbing), CFC, CUC, SCC, RG/RB/RR (registered), EC/ER (electrical). Leave out QB (qualified business, 128k rows).
  - Agent: BK/BL (broker), SL/SA (sales associate). The exact codes are UNVERIFIED beyond BK/BL seen in the file.
  - Architect: AR 13,258 (AA = firms; ID = interior designer, leave out).
  - Active = primary C and secondary A. Many CBC/CGC rows are C+I, meaning voluntarily inactive.
- Engineers: FBPE (fbpe.org) publishes the PE list as a PDF only, so not viable.
- Live test:
  - architect AR0007142 | C / I (inactive) | exp 02/28/2027
  - CRC 1118063 | C / A | exp 08/31/2028

### Texas: engineers and architects (adds two kinds to an existing state)
- TBPELS PE roster: https://tbpedownloads.s3-us-west-2.amazonaws.com/roster_pe.zip
  - 1.9 MB zip, one 6.7 MB CSV, 79,365 rows; "Files are updated daily".
  - Columns: pe_number, last/first/middle_name, expire_date (M/D/YYYY), date_granted, employer, branch1-3, Status (ACT 70,834 / INACTIVE 8,532).
  - Mailing addresses were removed by law from 2023-09-01. Roster published under Tex. Occ. Code 1001.208 ("the board shall prepare and publish a roster").
  - No licence terms stated.
  - Test: 120104 | ACT | exp 7/31/2027 | CIV | (name removed)
- TBAE architects: https://indreg.tbae.texas.gov/Reports/RegistrantRostersDownload?profession_type_id=3
  - xlsx, 0.99 MB, 14,565 rows, "realtime data".
  - Columns: Reg No, Prefix, First/Last/Middle Name, Firm Name, City, State, Lic. Status, init lic date, lic exp date.
  - Active registrants only.
  - Test: 26228 | Active | exp Jan 31 2027 | (name removed)
- A bug found in the existing TX TDLR source (data.texas.gov 7358-krk7): it has no `where`, but the dataset holds every TDLR licence (198k cosmetology operators, 283k apprentice electricians, tow trucks…). Any of these numbers verifies a "builder".
  - Suggested where: license_type in ('Electrical Contractor', 'Master Electrician', 'Journeyman Electrician', 'Residential Wireman', 'Journeyman Industrial Electrician', 'Maintenance Electrician', 'A/C Contractor', 'A/C Technician', 'Water Well Driller/Pump Installer', 'Appliance Installation Contractor', 'Elevator Contractor', 'Electrical Sign Contractor', 'Master Sign Electrician').
  - Water well drillers matter for rural land.
  - The dataset also contains junk footer rows ("salesforce.com ... Confidential"), and was last updated 2026-10-19, not daily.

### Vermont Division of Fire Safety: DFS Licensing MasterList (trades), Socrata
- data.vermont.gov cy8e-89cz; API https://data.vermont.gov/resource/cy8e-89cz.json
- Licence: ODbL (share-alike on derived databases, as with the IL source). Updated daily (rows updated 2026-11-06).
- 11,535 rows, active only ("Master list of all active licenses").
- Columns: license_number (e.g. EJ-04093), license_exp_date, first_name, last_name, type_desc, level_desc, address.
- Builder where: type_desc in ('Electrician', 'Plumber', 'Gas Installer', 'Oil Installer', 'Elevator Tradesman').
  - Electrician: Master 2,412, Journeyman 1,649, Special 347.
  - Plumber: Master 1,276, Journeyman 506, Special 201.
  - Leave out 'Boiler Inspector' and level 'Inspector'. TQP = fire alarm and sprinkler; optional.
- Vermont OPR (residential contractors, real estate, architects, engineers) was not found as open data (UNVERIFIED; OPR's lookup only).
- Test: EJ-04093 | Electrician Journeyman | exp 2028-05-31 | (name removed)

### Not viable (checked myself)
- Missouri DPR: listings moved into a Salesforce portal with reCAPTCHA.
- data.pa.gov fwj2-whnj: counts per county only.
- data.texas.gov tm3v-pfq9: Texas Medical Board.
- Delaware 56uc-mvju (septic) and 2dnk-irgr (well contractors) are open Socrata datasets. They could extend DE builders later; not profiled.
