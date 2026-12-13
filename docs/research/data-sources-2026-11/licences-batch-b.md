# Batch B — state licence open data (AZ, NM, NV, CA, LA, AR, OK, AL, MS, IA, KS, NE, SD, ND, WY)

Researched 2026-11-07. Downloads in `research/dl/batchB/`. Personal names reduced to initials; addresses/phones omitted.

## Summary — viable sources (free, file download, no login/CAPTCHA)
| # | State / agency | Kinds | File | Rows | Cadence | Active-only? | Terms |
|---|---|---|---|---|---|---|---|
| CA-1 | CSLB | all contractor classes (A, B, B-2, C10 elec, C36 plumb, C20 HVAC, C57 well, C42 septic) | DownLoadFile.ashx?fName=MasterLicenseData&type=C (CSV 77.9 MB) | 244,571 | daily ("Updated as of 11/6/2026") | current + expired-renewable; PrimaryStatus | ca.gov public domain; "no charge" |
| CA-2 | DCA Box (CA Architects Board; BPELSG) | architects, PEs | Architects_Data00.xls (TSV 6.7 MB), ProfEngrs…_Data00.xls (TSV 21.9 MB) | 39,902 / 119,493 | monthly | Active + Delinquent | ca.gov public domain; IPA/B&P 161 note |
| CA-3 | DRE | RE salesperson/broker | secure.dre.ca.gov/datafile/CurrList.zip (20.5 MB -> 71 MB CSV) | 426,716 | daily | yes (Licensed / Licensed NBA) | public domain per DRE conditions |
| AZ-1 | ADRE | RE salesperson/broker | services.azre.gov/PdbWeb/List/DownloadList/1 (CSV 49.9 MB) | 225,685 | live (on demand) | no — filter LicStatus | "sole risk of the user" disclaimer |
| NV-1 | NV Real Estate Division | RE S, BS, B | www.red.nv.gov/siteassets/administration/public-records/{salesperson,broker,broker-salesperson}.xlsx | 19,760 / 2,808 / 2,955 | monthly | yes (no status col) | none found (UNVERIFIED) |
| AL-1 | AL Licensing Board for General Contractors | commercial GC + elec/mech/plumb specialties, subs | licensesearch.alabama.gov/genconbd/FullRosterReport (CSV 2.0 MB) | 11,097 | live | mostly (Expiration + Extension dates) | none found (UNVERIFIED) |
| IA-1 | Iowa Data Hub (DIAL) | contractor registrations | data.iowa.gov/catalog/dataset/1052 (UI Download button only) | 18,257 (metadata) | weekly | yes | CC BY 4.0 — automation UNVERIFIED |
Partial: NM PE/PS roster PDF (weekly, parseable, has numbers+status+expiry); SD plumbing/septic PDFs (no licence numbers); AL Onsite Wastewater HTML table; KS KREC Excel via Accela report button; AR CLB nightly latestroster.csv (host unreachable — UNVERIFIED).

## California

### CA-1 CSLB contractors (VIABLE)
- Agency: Contractors State License Board (DCA). Kinds: all contractor classes — A (general engineering), B (general building), B-2 (residential remodel), C-10 electrical, C-36 plumbing, C-20 HVAC, C57 well drilling, C42 sanitation system (septic), etc.
- Page: https://www.cslb.ca.gov/onlineservices/dataportal/ContractorList.aspx ("MASTER LIST of CONTRACTORS").
- Direct file (works as a plain GET, no session/cookie needed, tested): https://www.cslb.ca.gov/OnlineServices/DataPortal/DownLoadFile.ashx?fName=MasterLicenseData&type=C  (CSV; an Excel variant is offered via the page's lbMasterExcel postback). The page itself is an ASP.NET dropdown/postback (select "License Master" -> link), no CAPTCHA, no login, no order form.
- Agency statement: "Fee: There is no charge for this service." Page showed "Updated as of 11/6/2026" (appears daily). No Content-Length (chunked, so size unknown in advance; it came to 77.9 MB, over the ~60 MB guide). Size 77.9 MB CSV, 244,571 rows. Companion files: Personnel (fName via "Personnel"), Workers' Comp.
- Scope (agency text): "all licenses that are currently renewed, or *expired but renewable. Licenses that are cancelled, revoked, or expired non-renewable are not included." In practice 244,569 of 244,571 rows had ExpirationDate >= today.
- Columns: LicenseNo; BusinessName / FullBusinessName; BusinessType (Sole Owner/Corporation/LLC/Partnership/JointVenture); IssueDate; ExpirationDate; InactivationDate/ReactivationDate; PrimaryStatus (CLEAR 232,888; suspensions e.g. 'Contr Bond Susp' 6,542, 'Work Comp Susp' 3,020, …21 values); SecondaryStatus; `Classifications(s)` pipe-separated (B 107,990; C10 29,198; C36 18,329; A 15,254; C20 12,252; B-2 1,762; C57 736; C42 sanitation); WC and bond columns; LastUpdate.
- Status logic for app: on record = present; active = PrimaryStatus=='CLEAR' and ExpirationDate>=today and no InactivationDate without reactivation.
- Terms: page footer links "Conditions of Use" = https://www.ca.gov/legal/conditions-of-use/ : "In general, information presented on this website, unless otherwise indicated, is considered in the public domain. It may be distributed or copied as permitted by law." Page disclaimer: "The information provided is current as of the date reflected below the download file link. Changes to license status can occur at any time. To verify the most current status of a license, please visit our Instant License Check feature." Emails withheld (B&P §27). No commercial-use restriction found.
- Live test: LicenseNo 1000002 | Sole Owner | IssueDate 01/10/2015 | ExpirationDate 01/31/2027 | PrimaryStatus CLEAR | Class C57 (well drilling) | LastUpdate 10/19/2026 | owner (name removed)

### CA-2 DCA "Public Information – Licensee Lists" (architects, engineers) (VIABLE)
- Agency: Department of Consumer Affairs, files per board. Page: https://www.dca.ca.gov/consumers/public_info/index.html — embeds public Box folder https://dca.box.com/s/oss6hf8jys2bmgxqd2gdz7w4oepm2il9 . Agency text: "Data is refreshed automatically at the beginning of each month." (Box contentUpdated 2026-11-06.) Not included: CSLB (separate), DRE (separate), Athletic Commission.
- Download (public Box shared-file link, no login): `https://dca.box.com/index.php?rm=box_download_shared_file&shared_name=oss6hf8jys2bmgxqd2gdz7w4oepm2il9&file_id=<f_id>`. CAVEAT: Box file IDs change each monthly refresh (files are re-created), so automation must first read the folder listing page (`https://dca.box.com/s/oss6hf8jys2bmgxqd2gdz7w4oepm2il9/folder/<folderId>`) to get the current file id. Folder IDs: Architects_0600 = 72554906673; ProfEngrsLandSurvyrsGeologist_7500 = 72556212335. (Box listing via the page's own token endpoint was not attempted.)
- Format: named `.xls` but actually tab-separated text with header. Columns: Agency Name, License Type, Speciality Code, License Number, Indiv/Org, Org/Last Name, First Name, Middle Name, Suffix, address…, Original Issue Date (MM-DD-YYYY), Expiration Date, School, Year Graduated, Degree, License Status. Also a `<Board>_Counts.csv`.
- Architects (California Architects Board): Architects_Data00.xls 6.66 MB, 39,902 rows. License Type: 'Architect' 21,172; 'Business Entity (dummy)' 18,729 (exclude); 'Temp-Architect' 1. Status: Active 21,872 / Delinquent 18,029. Live test: Architect 2950 | Indiv | issued 04-20-1960 | exp 05-31-2027 | Active | (name removed)
- Engineers (BPELSG): ProfEngrsLandSurvyrsGeologist_Data00.xls 21.9 MB, 119,493 rows. License Type values: Civil Engineer 62,839; Mechanical 17,624; Electrical 13,009; Structural 4,802; Geotechnical 1,413; Fire Protection 1,294; Traffic 1,642; Chemical, Control System, Agricultural, Corrosion, Industrial, Manufacturing, Metallurgical, Nuclear, Petroleum, Quality, Safety, Consulting Engineer; plus Land Surveyor, Professional Geologist, Engineering Geologist, Hydrogeologist, Geophysicist (non-engineer). No EIT/LSIT in file. Status: Active 107,303 / Delinquent 12,190 (current+delinquent only; agency describes status set as "Current, Delinquent and Inactive"). Licence number is numeric WITHOUT the board prefix (C, M, E, S, GE…) — key on (License Type, License Number). Live test: Civil Engineer 10056 | issued 04-14-1956 | exp 12-31-2026 | Active | (name removed)
- Terms: DCA page says data is provided "in accordance with the Information Practices Act, Civil Code § 1798.61, and Business and Professions Code § 161." Site conditions-of-use: https://www.ca.gov/legal/conditions-of-use/ (public-domain text quoted above). UNVERIFIED: whether Civ. Code 1798.61 imposes any use limit on these lists (for DRE it is applied only to the examinee list).

### CA-3 DRE real estate (VIABLE)
- Agency: California Department of Real Estate. Page: https://www.dre.ca.gov/Licensees/ExamineeLicenseeListDataFiles.html — "Lists of non-confidential examinee or licensee information may be downloaded free of charge in an Excel format." Field definitions: Form RE 776.
- File: https://secure.dre.ca.gov/datafile/CurrList.zip ("Licensee List ZIP (Updated Daily)"). HEAD: 20,521,255 bytes, Last-Modified Sat, 07 Nov 2026 08:20:08 GMT. Unzips to CurrList.csv 71.5 MB, 426,716 rows (rows repeat per related licence/officer; multiple_license_ind Y 22,755).
- Columns: lic_number (8-digit zero-padded), lic_type (Salesperson 287,904; Broker 90,475; Corporation 24,162; Officer 24,175), lic_status ('Licensed' 339,345; 'Licensed NBA' 87,371 = no broker affiliation), lic_effective_date, lic_expiration_date (YYYYMMDD), original_date_of_license, lastname_primary, firstname_secondary, related_lic_number/related_* (employing broker or officer), restricted_flag, county etc.
- Active only (current licensees). Other files: broker_associates_list.xls, new_licensees.xls, mlo_list.xls, ExamineeList.xls (examinee list restricted by Civ. Code 1798.61(b) to education-material mailing — not needed).
- Terms: DRE Conditions of Use (https://www.dre.ca.gov/Conditions.html): "OWNERSHIP In general, information presented on this web site, unless otherwise indicated, is considered in the public domain. It may be distributed or copied as permitted by law." Restriction stated only for the examinee list.
- Live test: 00129114 | Salesperson | Licensed | exp 20300317 | orig 19700406 | (name removed)

## Arizona

### AZ-1 ADRE real estate (VIABLE)
- Agency: Arizona Department of Real Estate, Public Database. Page: https://services.azre.gov/PdbWeb/List/ViewLists — "The lists are provided as comma-delimited text files (CSV) with the first line containing the column names… The lists are generated on demand and can take a few seconds to generate." No login/CAPTCHA (Cloudflare `__cf_bm` cookie set but plain curl GET succeeded).
- Files: Individual Licenses https://services.azre.gov/PdbWeb/List/DownloadList/1 (Individuals.csv, 49,934,672 bytes, 225,685 rows); Entity Licenses https://services.azre.gov/PdbWeb/List/DownloadList/2 (Entities.csv, 1,934,496 bytes; not downloaded). Generated on demand (=live); no Last-Modified header; per-row LastModified column.
- Columns: LastName, FirstName, MiddleName, OriginalDate, ExpireDate, LicNumber (e.g. 'SA040043000', 'BR007319000' — trailing spaces, trim), LicCategory ('Real Estate' 221,841 / 'Cemetery' 3,158 / 'Campground' 686 — keep Real Estate), LicType (Salesperson 195,093; Broker 30,304; Unlicensed 283, Candidate 5 — exclude these two), LicStatus (Terminated 141,441; Active 59,935; Eligible 11,869; Expired 6,725; Inactive 3,233; Suspended 737; Revoked 723; Cancelled 603; Denied 419), EmploymentType, EmployerLegalName, EmployerLicNumber, mailing address, LastModified.
- NOT active-only: includes historical/terminated records -> filter LicStatus=='Active'.
- Terms (home page https://services.azre.gov/PdbWeb/): "Download lists of data that can be imported into your own applications for creating reports, generating statistics, etc." and "The Department of Real Estate cannot guarantee the accuracy of the data provided on this web site and all information obtained shall be used at the sole risk of the user. The Department of Real Estate and the State of Arizona accept no liability and shall be held harmless by the user of the data obtained through this web site for any loss or damage that results from the use of the data." No commercial-use restriction stated.
- Live test: SA040043000 | Salesperson | Active | exp 10/31/2028 | orig 11/1/1990 | LastModified 10/19/2026 | (name removed)

### AZ-2 ROC contractors — NOT VIABLE (automated)
- roc.az.gov/posting-list ("List of Current Active Contractors", CSVs: All Current Contractors / Commercial / Dual; per search-engine snippet ~54,721 records, 11.66 MB, last updated 2025-03-24 — UNVERIFIED) returns HTTP 403 Cloudflare "Just a moment..." JS challenge to curl and WebFetch (also azroc.gov). Treat as CAPTCHA-gated; did not try to bypass. A human can download it in a browser; worth a manual check of file URL/terms.

### AZ-3 Board of Technical Registration (architects, engineers) — NOT VIABLE
- btr.az.gov and azbtr.gov both 403 Cloudflare challenge. Per search snippets of board pages (UNVERIFIED): lists of registrants are sold under A.R.S. §39-121.03 ($0.25/name, cap $300 non-commercial; $250 minimum commercial). Only an online registrant search otherwise.

## New Mexico

### NM-1 Board of Licensure for Professional Engineers & Professional Surveyors — PARTIAL (free PDF roster, not CSV)
- Page: https://www.sblpes.state.nm.us/rosters/ — "Roster of Licensees, Interns, and Applicants" posted as PDF, refreshed roughly weekly (10.9.26 and 10.16.26 editions linked). A printed/electronic roster "and updates" otherwise needs a request form and "There will be a cost associated with generating, printing, and handling."
- File: https://www.sblpes.state.nm.us/wp-content/uploads/2026/10/Roster-of-Licensees-Interns-and-Applicants-10.16.26.pdf — 8,390,216 bytes, Last-Modified Fri, 16 Oct 2026 21:15:37 GMT. URL changes with each edition (wp-content/uploads/YYYY/MM/…-M.D.YY.pdf), so automation must re-read the roster page for the latest link.
- Layout (pdftotext -layout parses cleanly): License Type | Full Name | License # | City | State | Zipcode | License Status | Expiration Date. ~28,900 parsed rows. Types: Professional Engineer (Active 11,605; Lapsed 8,975; Retired 1,830; Inactive 823; Pending 746; Deceased 253; Revoked/Probation/Suspended few), Professional Surveyor, Engineer Intern / Surveyor Intern (exclude). Includes all historical statuses.
- Terms: none found on the page beyond the cost note for custom rosters. UNVERIFIED reuse terms.
- Live test: 26447 | Professional Engineer | Active | exp 12/31/2026 | (name removed)
### NM-2 RLD Construction Industries Division (contractors, electrical, plumbing/mechanical) — NOT VIABLE: only Salesforce license lookup (nmrldlpi.my.site.com) / PSI verify; full lists are sold under RLD "Licensing List Fee Schedule" (NMSA 14-3-15.1; $100 for 1–500 licensees up to $1,500 for 5,001+), and NMSA 60-13-9 says list copies are furnished "upon request and payment of a reasonable fee".
### NM-3 NM Real Estate Commission (RLD Boards & Commissions) — NOT VIABLE: "Purchase a List of Licensed Individuals" (https://nmrldlpi.my.site.com/bcd/s/license-list-request) — paid order form; otherwise Salesforce lookup only.
### NM-4 Board of Examiners for Architects (bea.state.nm.us, Salesforce site) — NOT VIABLE: no roster file found; statute says roster copies "may be distributed or sold"; only lookup. UNVERIFIED whether a free roster exists inside the Salesforce site.
### NM open data: data.nm.gov does not resolve (no state Socrata/CKAN portal found).

## Nevada

### NV-1 Real Estate Division active licensee lists (VIABLE)
- Agency: Nevada Dept of Business & Industry, Real Estate Division. Page: https://red.nv.gov/Content/Administration/Active_Licensee_Lists/ — "The Nevada Real Estate Division updates lists of active licensees, registrants, and certificate and permit holders … on a monthly basis. (Note: These lists are Excel spreadsheets…)". Page labelled "October 2026".
- Files (stable URLs, 301 -> www.red.nv.gov): https://www.red.nv.gov/siteassets/administration/public-records/salesperson.xlsx (1,790,582 B; 19,760 rows), broker.xlsx (319,027 B; 2,808 rows), broker-salesperson.xlsx (295,496 B; 2,955 rows). All Last-Modified Thu, 15 Oct 2026 23:45:06 GMT. Others on the page: property-manager, business-broker, appraiser, amc, cam, ios (inspectors of structures), hoa, energy-auditor, reserve-study-specialist, timeshare-agent.
- Columns: License No (prefix encodes type: 'S.0036002', 'BS.0144746', 'B.0046285.LLC'), Expiration Date (Excel serial — 46568 = 2027-06-30), First Issuance Date (serial), Name, Company, Address, City, State, Zip Code, County, BLN (business licence no.), VET. No status column — ACTIVE ONLY (absence = not active / unknown).
- Kind -> file: Salesperson, Broker-Salesperson, Broker (+ Property Manager if wanted).
- Terms: none found on the page; footer links only to the nv.gov privacy policy ("Copyright © 2026 State of Nevada - All Rights Reserved" on nv.gov). UNVERIFIED reuse terms; no fee or form for these lists (paid "Fee Schedule"/"Request Form" applies to other public records).
- Live test: S.0036002 | Salesperson | exp 2027-06-30 | first issued 1995-06-14 | (name removed) (active by presence).

### NV-2 State Contractors Board — NOT VIABLE (as a file): NSCB's list-request form says "Listings of active license contractors are available on our website at https://app.nvcontractorsboard.com/Clients/nvscb/Public/ContractorListing/ListingSearch.aspx at no charge"; other lists $100 (≤500 records) / $200. That free listing is an ASP.NET search form (County × Classification), not a file URL; per rules I did not automate it. UNVERIFIED whether its result page offers an Excel export — worth a manual browser check.
### NV-3 Board of Architecture, Interior Design & Residential Design — NOT VIABLE: only "Registrant Directory" search (https://nsbaidrd.org/registrant-directory/).
### NV-4 Board of Professional Engineers & Land Surveyors — NOT VIABLE: license lookup only (https://nvbpels.org/find-engineers-land-surveyors/); the only roster file is a 2021 PLS (surveyor) master list PDF. NRS 625.170 roster may be "distributed or sold".

## Louisiana — no viable bulk source
- LSLBC contractors (commercial, residential, home improvement, mold; electrical/mechanical/plumbing are LSLBC classifications; plumbers separately licensed by State Plumbing Board): only search pages at https://arlspublic.lslbc.louisiana.gov/Public/DetailedSearch/… (results can be exported as CSV per search — that is search automation, not a bulk file). NOT VIABLE.
- LREC real estate: "Request Roster" at https://portal.lrec.gov/Public/RequestRoster is an order form ("Your Order Amount Due is $") — paid. NOT VIABLE. Lookup only at portal.lrec.gov/Public/Search.
- LAPELS engineers: Roster Request Form (https://www.lapels.com/docs/lists/Roster_Request_AR.pdf): "Prices for lists are $100 for the first 1000 names ($100 minimum charge) and $100 for each additional 1000 names." Paid. NOT VIABLE. (lapels.com also posts a "List of Expired Licensees" HTML table per renewal cycle — not a licence roster.)
- State Board of Architectural Examiners (lastbarchs.com / lsbae.org): host did not respond to curl (connection failed); no roster download found. NOT VIABLE / UNVERIFIED.

## Arkansas — no verified viable source
- Contractors Licensing Board (commercial + residential builders/remodelers): search engines index the board search page (https://www.arkansas.gov/clb/search.html -> 301 to http://aclb2.arkansas.gov/clbsearch.php) with text "A complete roster is generated nightly. Click here to download it: latestroster.csv". From here aclb2.arkansas.gov (170.94.199.3) timed out on :80 and refused :443 (curl and WebFetch), so file, size, columns and terms are UNVERIFIED. POTENTIALLY VIABLE — worth retrying from another network / a browser (candidate URL http://aclb2.arkansas.gov/latestroster.csv, UNVERIFIED path).
- Dept of Labor & Licensing roster pages (https://labor.arkansas.gov/resources/rosters/): AREC real estate ("Agent Search"), Board of Electrical Examiners, HVAC/R Licensing Board, PEPS engineers (individual + firms), ASBALAID architects — all are WordPress search forms with an "Export" button capped at 3,000 records ("If the exported report appears blank, your search returned more than 3,000 records…"). Search automation, not bulk files -> NOT VIABLE. Plumbing (Dept of Health) not checked.
- portal.arkansas.gov "AR electrician licensee data download" page resolves to a generic "Search The Electrician Roster" page — no file found.
- No state open-data portal (data.arkansas.gov does not resolve).

## Oklahoma — no viable source
- CIB (electrical, plumbing, mechanical/HVAC, roofing; no statewide GC licence): only GLSuite licensee search https://okcibv7prod.glsuite.us/GLSuiteWeb/Clients/OKCIB/Public/LicenseeSearch/LicenseeSearch.aspx and roofing search (verify.cib.hbesystems.com). NOT VIABLE.
- OREC: only "Online Registry" verification SPA at https://lic.ok.gov/PublicPortal/OREC/ (webs/orec/register). No roster download. NOT VIABLE.
- data.ok.gov (CKAN): package_search for license/licensee/contractor/real estate/engineer finds nothing relevant (only a 2019 "occupational-licensing-directory" and motor-vehicle lists).

## Alabama

### AL-1 Licensing Board for General Contractors (VIABLE)
- Agency: Alabama Licensing Board for General Contractors (commercial/prime contractors ≥ $50k incl. electrical, plumbing, HVAC, MU (municipal & utility) specialties; plus registered subcontractors "S-" numbers). Page: https://licensesearch.alabama.gov/genconbd (state OIT-hosted "License Verification List"; linked as "License Roster" from https://genconbd.alabama.gov/). Page offers "Download License Verification List (CSV)".
- File: https://licensesearch.alabama.gov/genconbd/FullRosterReport — text/csv, attachment GenConLicenses.csv, Content-Length 2,009,728; 11,097 rows (6,989 numeric licences + 4,107 'S-' subcontractor registrations). No Last-Modified; generated live on request.
- Columns: Name (business), License_Number, Address, City, State, Zip, Phone_Number, fax, Bid_Limit (e.g. 'U UNLIMITED', 'E 3000000'), Specialty (comma list of CODE: NAME — BC building construction 2,336, BC-S, MU, H/RR, HS, E electrical, M-S mechanical, PLUMBING/HVAC under SUBCONTRACTOR, REP reciprocity, and an 'INACTIVE' token appears 108×), Expiration_Date (M/D/YYYY), Extension_Date.
- No status column. 2,686 rows have Expiration_Date < today but Extension_Date 12/31/2026 (grace/extension) -> treat as active until Extension_Date; rows with 'INACTIVE' in Specialty = inactive. Appears to list only current/extended licences (UNVERIFIED that lapsed licences are dropped).
- Note: residential builders are licensed separately by the Home Builders Licensure Board (see below), not in this file.
- Terms: https://licensesearch.alabama.gov/Home/Policies has only privacy/accessibility statements; no reuse restriction found. UNVERIFIED licence-of-use.
- Live test: 56255 | BC: BUILDING CONSTRUCTION, REP: Reciprocity TN | Bid limit UNLIMITED | exp 7/31/2027 (business name omitted). Second: 53745 | E: ELECTRICAL | bid limit E 3,000,000 | exp 9/30/2026, extension 12/31/2026.

### AL-2 Onsite Wastewater Board (septic installers/pumpers) — PARTIAL
- https://licensesearch.alabama.gov/AOWB renders the full roster (~1,598 rows) as one HTML table (NAME, LIC #, Type e.g. 'Advanced Level 1 Installer'/'Basic'/'Pumper', ISSUED DATE, BASE COUNTY, SERVICE COUNTIES); no CSV link, no expiry/status column. Would need HTML parsing of a list page (not a search). Not counted as viable.

### AL — not viable
- Home Builders Licensure Board (residential builders/remodelers): GLSuite search only (https://alhobv7prod.glsuite.us/GLSuiteWeb/Clients/ALHOB/Public/LicenseeSearch.aspx).
- Real Estate Commission: "List Request Service" (https://arec.alabama.gov/pages/professionals/online/list_request.aspx) delivers comma-delimited ASCII lists of licensees but costs $10.00 per list (per search-engine snippet of arec.alabama.gov/apps/listrequest — fee UNVERIFIED on-page). Paid -> not viable without Atharv's approval (cheap; could be a manual monthly buy, but check terms).
- Board of Licensure for Professional Engineers & Land Surveyors: LearningBuilder verification search only (bels.learningbuilder.com).
- Board for Registration of Architects: search only (https://www.onlineboa.org/public/licensesearch).

## Mississippi — not viable
- MSBOC (commercial + residential contractors): only search at http://search.msboc.us/ (ColdFusion search, disclosure: "we recommend you contact our office before making any decisions…"). No roster file. No state open-data portal (data.ms.gov does not resolve).

## Iowa

### IA-1 Iowa Data Hub — "Active Iowa Construction Contractor Registrations" (VIABLE licence-wise; automation UNVERIFIED)
- Agency: DIAL, Env. Health and Contractor (contractor registration, formerly Labor Commissioner). Iowa has registration, not competency licensing, for general contractors.
- Page: https://data.iowa.gov/catalog/dataset/1052 (Iowa Data Hub, a Google/Looker/BigQuery-backed Next.js app that replaced Socrata in 2025; old Socrata SODA URLs no longer work). Linked from DIAL's "Find a Record or License" page https://dial.iowa.gov/records.
- Metadata (from the page's embedded JSON): table `active_construction_contractors`; source SQL = construction_contractors WHERE UPPER(status)='REGISTERED' AND expire_date >= CURRENT_DATE -> ACTIVE ONLY; numRows 18,257; updateFrequency "Weekly"; lastUpdated 2026-11-03T11:09:46-06:00; Public License Type: "[CC BY](https://creativecommons.org/licenses/by/4.0/)" (attribution required; user guide asks for a citation incl. agency, title, "Iowa Data Hub", access date, persistent URL).
- Columns: registration_number, first_name, last_name, business_name, address_1, address_2, city, state, zip_code, county, issue_date, expire_date, primary_activity (NAICS 23xxxx code/text, e.g. 236115 New Single-Family Housing, 238210 Electrical, 238220 Plumbing/HVAC). No status column (active by presence).
- Access: dataset page has a "Download" button (JS/server action); no documented public API or stable file URL found (user guide https://go.iowa.gov/y99T describes only UI downloads). Did not download a file -> row count/columns from metadata only; NO live test row. Automated access UNVERIFIED — may need a manual periodic download or a question to data@iowa.gov / the Assistance Request Form.
- Other Iowa Data Hub items: dataset 560 Asbestos Licensed Professionals, 561 Asbestos Permitted Contractors (not in scope). Catalog searches for electrical/plumbing/real estate/engineer/architect find nothing else.

### IA — not viable
- Electrical Examining Board: Salesforce search https://dps-eeb.my.site.com/LicenseSearchPage.
- Plumbing & Mechanical Systems Board (plumbing, HVAC, sheet metal, hydronic): AMANDA portal search (amanda-portal.idph.state.ia.us/adpereh).
- Real Estate Commission, Engineering & Land Surveying board, Architectural Examining Board: Professional Licensing Bureau Salesforce search https://ia-plb.my.site.com/LicenseSearchPage. Iowa Code 543B.42: commission prepares a licensee list at least annually and mails it "to any person in this state upon request" — not an online file (fee/terms UNVERIFIED).

## Kansas — no statewide contractor licence (cities/counties license builders and trades)
- Real Estate Commission (KREC): per KREC page (search-engine snippet; krec.ks.gov returns Akamai 403 to curl/WebFetch): "Visit the Public Portal and click the KREC Licenses tab. A Reports dropdown menu will appear… Click Licensee Data and the report will download as an Excel file. Data is subject to change daily." Listing covers "Active, Inactive, Suspended, Revoked, Expired, and Deceased Licensees". The portal is Accela Citizen Access (licensing.ks.gov/verification_krec -> aca-prod.accela.com/KANSAS). A free file exists but only via a JS report button in a portal — no stable URL; not downloaded. POTENTIALLY VIABLE (manual download), automation UNVERIFIED; terms UNVERIFIED.
- Board of Technical Professions (engineers, architects, surveyors, geologists, landscape architects): ksbtp.ks.gov 403 to curl; verification search at licensing.ks.gov/Verification_KBTP_213; KSA 74-7010 roster "provided in accordance with the Kansas open records act" (request). NOT VIABLE.

## Nebraska — no statewide competency licence for general contractors (DOL contractor registration only)
- Dept of Labor contractor registration: search only (https://dol.nebraska.gov/conreg/Search). NOT VIABLE.
- State Electrical Division (electricians, electrical contractors): "Licensee List Orders" at https://www.nebraska.gov/sed/lists/list.cgi — an order form (filters by licence type/state/city); fee UNVERIFIED. Lookup at nebraska.gov/sed/search. NOT VIABLE as open data.
- Real Estate Commission: verification at https://nrec.igovsolution.net/online/Verification/Individual only. NOT VIABLE.
- Board of Engineers & Architects: lookup only (https://ea.nebraska.gov/ -> nebraska.gov/ea/search). NOT VIABLE.
- No open-data portal (data.nebraska.gov serves the nebraska.gov home page).

## South Dakota — no statewide GC licence; state licenses electricians (Electrical Commission), plumbers + septic installers (Plumbing Commission), real estate, engineers/architects (Board of Technical Professions)
- Plumbing Commission — PARTIAL (free PDFs, no licence numbers): https://dlr.sd.gov/plumbing/consumer_info.aspx "Lists of Licensees": List_of_licensed_plumbers.pdf (688,633 B, Last-Modified Wed, 04 Nov 2026; "Revised 10/23/2026"), list_of_specialty_licensees.pdf, list_of_small_wastewater.pdf (septic installers). Columns: City | License Type (incl. apprentices — exclude) | Name | Expiration Date. NO licence number column -> cannot verify a number; name match only. A "Licensee Roster" request form sells e.g. "Active Plumbing Contractor Licensees - $20".
- Electrical Commission, Real Estate Commission (license_verification_system), Board of Technical Professions: lookup only. SDCL 36-21A-26 lets the RE commission charge a fee for its list. NOT VIABLE.

## North Dakota — statewide contractor licence exists (Secretary of State, jobs > $4,000, NDCC 43-07)
- Secretary of State contractors: search at https://firststop.sos.nd.gov/search/contractor; bulk "Active Contractor Records One-Time List - $40; New Contractor Records Subscription - $40 each month" (https://www.sos.nd.gov/services/data-list-requests). Paid -> NOT VIABLE without approval.
- State Electrical Board (ndseb.com), State Plumbing Board (Wix site lookup), Real Estate Commission ("Licensee Directory" https://services.realestatend.org/directory/ — a search directory), PE/LS board (https://services.ndpelsboard.org/verify/): lookup only. NOT VIABLE. Architects board not checked in detail (UNVERIFIED).

## Wyoming — no statewide GC licence (cities license); state licenses electricians/electrical contractors (Dept of Fire Prevention & Electrical Safety), real estate, engineers/surveyors, architects
- DFPES electrical: eLicense portal only (https://wsfm.wyo.gov/electrical-safety/licensing). Real Estate Commission: verify at online.wyrec.org/#/verifylicense. Engineers & Surveyors board: verification page only (Google Sites). Architects board: https://architects.wyo.gov/public/lookup. No roster files found. NOT VIABLE.

