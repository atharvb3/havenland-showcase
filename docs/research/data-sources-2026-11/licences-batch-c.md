# Batch C: state licence data (WA, OR, OH, MI, PA, NJ, MD, MA, IN, ME, NH, RI, WV, AK, HI, NY)

Researched 2026-11-07. Probes used curl and Socrata/CKAN APIs. Downloads are in research\dl\batchC\ and scripts in scratchpad\scripts_batchC\.
Personal names in the live tests are cut to initials. Addresses, emails and phones are left out.
UNVERIFIED marks anything I could not confirm.

Two probes were blocked by this session's permission classifier, not by the sites: an ASP.NET postback to the Oregon REA roster generator, and the data.ohio.gov signed download URL. I did not try to get around either block. Both are marked UNVERIFIED below.

---

## VIABLE (free, bulk, machine-readable)

### Oregon: CCB Active Licenses (builders), data.oregon.gov Socrata `g77e-6bhs`
- Agency: Oregon Construction Contractors Board.
- Page: https://data.oregon.gov/d/g77e-6bhs
- API: https://data.oregon.gov/resource/g77e-6bhs.json?license_number=XXXX
- Bulk CSV: https://data.oregon.gov/api/views/g77e-6bhs/rows.csv?accessType=DOWNLOAD
- Size: 56,693 rows but only 45,843 distinct `license_number`, so one licence can have several rows (see `related_key`/`related_type`).
- Cadence: metadata says "Data Publishing Frequency: Daily". rowsUpdatedAt was 2026-11-07 18:10 UTC.
- Columns:
  - Licence number: `license_number`
  - Type code: `license_type`; text: `endorsement_text`
  - Expiry: `lic_exp_date` (MM/DD/YYYY text)
  - Name: `full_name`; responsible managing individual: `rmi_name`
  - Also: `orig_regis_date`, bond and insurance company/amount/expiry, `exempt_text`
  - No status column. The dataset is "Contractors who can legally work in the State of Oregon", so every row is active. A licence that is absent counts as not active.
- Licence type values (count):
  - Keep: RGC Residential General Contractor 30,689; RSC Residential Specialty 7,553; CGC2 5,525; CSC2 2,494; CGC1 2,283; CSC1 987; RLC Residential Limited 919; RD Residential Developer 105; CD 49; RHSC 37; RRC 13.
  - Not builders: LBPR lead-paint renovation 4,496; OCHI home inspector 615; OCLS locksmith 485; RHISC 263; RLSC 113; CF flagging 43; RHEPSC 24.
- Licence: Socrata licenseId USGOV_WORKS, "Public Domain U.S. Government" (termsLink https://www.usa.gov/government-works). No restrictions found.
- Live test: `100215 | RGC | exp 02/06/2028 | (name removed)` 

### Oregon: BCD Active Contractor/Individual Licenses (electrical, plumbing, boiler, elevator, manufactured dwelling installers, inspectors), data.oregon.gov `vhbr-cuaq`
- Agency: DCBS Building Codes Division.
- Page: https://data.oregon.gov/d/vhbr-cuaq
- API: https://data.oregon.gov/resource/vhbr-cuaq.json?licnbr=XXXX
- Size: 46,626 rows. Last-Modified Sat, 07 Nov 2026 01:22 GMT.
- Cadence: metadata says "Data Publishing Frequency: Monthly". The actual Last-Modified suggests it refreshes more often.
- Description (verbatim): "list of all active license holders as required by Oregon Revised Statute Chapter 192. License types include inspector code certifications and electrical, plumbing, boiler, elevator, prefab and manufactured dwelling contractor licenses for individuals and businesses."
- Columns:
  - Number: `licnbr`
  - Category: `profession` (Electrical / Plumbing / Boiler / Certification / Elevator / Prefab / RV and Manuf Dwellings / Combo License)
  - Type: `lictype`
  - Name: `full_name`, plus `dba`
  - Status: `lic_status` (only "Active")
  - Expiry: `expiration_date` (M/D/YYYY text)
  - Also: address and county
- Values that matter:
  - Electrical: J-General Journeyman 13,440; S-General Supervising Electrician 2,741; C-Electrical Contractor 1,444; LEA/LEB limited energy; LME; LR-Ltd Residential 424; LHR-Ltd Maint Contractor HVAC/R 486; CPI pump installer
  - Plumbing: JP-Journeyman Plumber 4,466; PB-Plumbing Contractor 1,919; WHI water-heater installer; WTI water treatment installer
  - Manufactured dwellings: MDI-Manuf Dwelling Installer 149
  - Exclude: Certification/inspector types; CL1-Trainee/Helper (240). Apprentices do not appear.
- Licence: Socrata licenseId PUBLIC_DOMAIN ("Public Domain").
- Live tests:
  - `26885J | Electrical | J-General Journeyman | Active | exp 10/1/2027 | (name removed)`
  - `PB2549 | Plumbing | PB-Plumbing Contractor | Active | exp 7/1/2029 | (a company)`
- Oregon well constructors (OWRD) and septic installers (DEQ) were not checked.

### Washington: L&I Contractor License Data, data.wa.gov `m8qx-ubtq` (already known; confirmed here)
- Agency: WA Labor & Industries.
- API: https://data.wa.gov/resource/m8qx-ubtq.json
- Licence: PDDL (Open Data Commons Public Domain Dedication and License).
- Cadence: metadata says "updated thee [sic] times per day: 7:30 a.m., 12:15 p.m., 5:15 p.m."
- Rows: about 161.5k. `contractorlicensetypecode` values: CC Construction Contractor 149,053; EC Electrical Contractor 9,264; PC Plumbing Contractor 3,119; LC Elevator Contractor 124.
- Holds every status, not just active. `statuscode`/`contractorlicensestatus`: A ACTIVE 76,237; E EXPIRED 61,363; S SUSPENDED 9,719; R RE-LICENSED 9,300; O OUT OF BUSINESS 4,698; plus I, B, P, C, X.
- Columns: `contractorlicensenumber`, `contractorlicensestatus`, `licenseexpirationdate`, `businessname`, `primaryprincipalname`, `specialtycode1/2`, `ubi`.
- Live test: `YOURSYS966DH | ELECTRICAL CONTRACTOR | ACTIVE | exp 2028-02-18 | (business)`
- Electrical and plumbing contractor businesses are in this dataset. Individual electrician and plumber certificates (journeyman, trainee and so on) are not on data.wa.gov. Catalog searches for electrician, electrical, plumber, plumbing and "Labor Industries" found only the five contractor datasets, apprenticeship datasets and public-works datasets.

### Michigan: LARA Bureau of Professional Licensing "FOIA" lists (real estate, architects, PEs)
- Page: https://www.michigan.gov/lara/bureau-list/bpl/license-lists-and-reports
- The links are public Accela report links. No login, no fee, no CAPTCHA. The page HTML redirects by JavaScript to ShowReport.aspx, which returns an xlsx. Only a session cookie from the first page is needed.
  - Real estate: https://aca-prod.accela.com/MILARA/Report/ReportParameter.aspx?module=Licenses&reportID=32411&reportType=LINK_REPORT_LIST, then `.../Report/ShowReport.aspx?module=Licenses&reportID=32411&reportType=LINK_REPORT_LIST`
  - Professions A–L, which includes Architect: reportID=32408, reportType=LINK_REPORT_LISTD
  - Professions P–V, which includes Professional Engineer: reportID=32410
  - Also offered: M–O 32409, Cosmetology, Nursing, Pharmacy, "Real Estate Active Employees" 32068, "Real Estate Employer Info of Active Licenses" 32088
- Format: xlsx (filename BPL_EXT_LicPubList_REC_MUL_SSRS.xlsx). Generated live from MiPLUS. The page says "Real time data is queried".
  - Real estate: 8.4 MB, 63,469 data rows
  - A–L: 11.1 MB, 82,921 rows
  - P–V: 15.7 MB, 116,423 rows
- Columns: Last Name, First Name, Middle Name, Suffix, Facility Name, Profession, Type, Specialities, **License No**, **Status**, Issue Date, **Expiration** (Excel serial dates), Addr 1–3, City, State, Zip, County, Email.
- Page text: "The license information is for active licenses". In practice the lists also hold a few Suspended, "Active - In Late Renewal" and limited-status records.
- Values that matter:
  - Real estate (Profession "Real Estate", Type): Salesperson 40,813; Prin Associate Broker 6,725; Broker Company 6,617; Non Prin Associate Broker 4,921; Broker Individual 3,320; Branch Office 1,053. Also 19 Suspended.
  - PE: Profession "Professional Engineer", Type "Professional Engineer", 22,862 Active. EITs are not listed.
  - Architect: Profession "Architect", Type "Architect", 5,941 Active. Landscape Architect 597.
- Terms: none on the page. The lists are labelled "FOIA" lists and include emails. UNVERIFIED: any reuse limit. michigan.gov/policies returned 403 to the fetcher.
- Live tests (Excel serials converted):
  - `6501456155 | Real Estate | Salesperson | Active | issued 2024-02-29 | exp 2027-02-28 | (name removed)`
  - `6201062986 | Professional Engineer | Active | issued 2015-08-21 | exp 2027-08-21 | (name removed)`
  - `1301052205 | Architect | Active | issued 2005-03-18 | exp 2028-03-18 | (name removed)`
- Not covered: residential builders, M&A contractors, electricians, plumbers and mechanical trades are under the Bureau of Construction Codes, in a separate Accela module. That bureau offers only a lookup (aca-prod.accela.com/LARA) or LARA FOIA list requests. The CSCL list form, which sends xlsx by email, covers only security, funeral and similar professions. Not viable for builders or trades.

### New Jersey: Division of Consumer Affairs "Standard Files" (HIC, electrical, plumbing, HVACR, architects, PEs; not real estate)
- Source: DCA licensee-list page https://www.njconsumeraffairs.gov/requestlist. Incapsula bot wall blocks curl and WebFetch. Search snippet: "offers licensee lists online, which can be downloaded at no charge", with the standard list "includes the entire database of professional licensees" hosted at https://app.box.com/v/DCAStandardFiles. UNVERIFIED verbatim, because I could not load the page myself.
- Public Box folder, as of 2026-11-07 (files dated 10-01-2026):
  - `Standard Facilities with active statuses 10-01-2026.txt`: 12,314,353 B, 50,720 rows
  - `Standard Facilities with all statuses & discipline`: 23.2 MB
  - `Standard Individuals with active statuses`: 70,637,195 B, 302,588 rows
  - `Standard Individuals with all statuses with discipline`: 415 MB
- Direct download: `https://app.box.com/index.php?rm=box_download_shared_file&vanity_name=DCAStandardFiles&file_id=f_2499582494208` (facilities active). Individuals active is file_id `f_2499580979638`. Both redirect to public.boxcloud.com, which returns Content-Length and Content-Disposition. File IDs change when new files are posted, so list the folder first.
- Cadence: UNVERIFIED. The file name is dated the 1st of the month, so probably monthly.
- Download note: I downloaded the facilities file in full. The individuals file is 70 MB, just over the ~60 MB cap, so I streamed it through awk to count types and kept only counts and a few samples.
- Format: '%'-delimited text, CRLF, 25 fields. The header line is a truncated SQL expression: `PN.PROFESSION_NAME, CIL.ITEM_TEXT (licence type), L.LICENSE_NO, CI.ITEM_TEXT (status), L.ISSUE_DATE, L.EXPIRATION_DATE (DD-MON-YY), L.DATE_LAST_RENEWAL, CIS.ITEM_TEXT (obtained by), P.IS_ORGANIZATION, P.FIRST_NAME, P.MIDDLE_NAME, P.LAST_NAME, P.<suffix>`. The rest are inferred: org/display name, address lines, city-state-zip, city, state, zip, county, a flag, email, phone. The "active" files contain only status = Active.
- Values that matter:
  - Individuals: Engineers & Land Surveyors / Professional Engineer 6,890 (+ "Prof. Engineer & Land Surveyor" 26; exclude Engineer-In-Training 976, LSIT); Architecture / Registered Architect 3,178; Electrical Contractors / Electrical Contractor 2,289 (+ Class A Journeyman Electrician 832, Class B Wireman 15; exclude Class A Electrical Apprentice 16); Master Plumbers / Master Plumber 1,727 (+ Journeyman Plumber 27); HVACR / Master HVACR Contractor 1,586.
  - Facilities: Home Improvement Contractors / "Home Improvement Business Contr" 26,104 (+ "Home Elevation Business Contr" 16); Electrical Contractors / "Electrical Business Permit" 2,879; Engineers & Land Surveyors / Certificate of Authorization 1,876; Architecture / Certificate of Authorization 668.
  - Caveat: the PE and architect counts look low next to what NJ is known to have (UNVERIFIED completeness). Some "Active" CE-sponsor rows carry past expiry dates.
- Real estate is NOT in these files. The NJ Real Estate Commission sits under DOBI, which has only a licensee search (nj.gov/dobi/division_rec). Not viable.
- Terms: no terms text on the Box folder. DCA page terms are UNVERIFIED (blocked by bot wall). The search snippet says the file omits phones, yet the files contain phone and email fields.
- Live tests:
  - `13VH06940100 | Home Improvement Contractors | Home Improvement Business Contr | Active | issued 27-AUG-12 | exp 31-MAR-27 | (org)`
  - `24GE01512700 | Professional Engineer | Active | exp 30-APR-28 | (name removed)`
  - `21AI00427100 | Registered Architect | Active | exp 31-JUL-27 | (name removed)`
  - `34EI00179900 | Electrical Contractor | Active | exp 31-MAR-27 | (name removed)`
  - `36BI00060000 | Master Plumber | Active | exp 30-JUN-27 | (name removed)`
  - `19HC00010200 | Master HVACR Contractor | Active | exp 30-JUN-28 | (name removed)`

### New York: data.ny.gov (already known `yg7h-zjbf`; minor extras)
- `yg7h-zjbf` Active Real Estate Salespersons and Brokers. NYS DOS. Posting Frequency Daily. Active only.
  - Types: REAL ESTATE SALESPERSON 76,314; ASSOCIATE BROKER 15,955; INDIVIDUAL BROKER 9,056; LIMITED LIABILITY BROKER 8,201; CORPORATE BROKER 7,349; TRADENAME BROKER 1,866; PARTNERSHIP BROKER 125; REAL ESTATE PRINCIPAL OFFICE 25,663; REAL ESTATE BRANCH OFFICE 1,426.
  - Columns: `license_number`, `license_type`, `license_expiration_date`, `license_holder_name`, `business_name`. No status column.
  - Live test: `10401259209 | REAL ESTATE SALESPERSON | exp 2028-02-24 | (name removed)`
  - Socrata license field: empty. data.ny.gov terms not fetched (UNVERIFIED).
- Minor datasets:
  - `r9fr-48vu` Licensed Home Inspectors: 2,230 rows, daily. Has `uid`, expiry, name; no licence-number field.
  - `q35v-e8qb` Manufactured Housing Program Certified Entities: 1,357 rows, weekly. Columns: `certification_number`, `certification_type`, `expiration`.
  - `civu-giic` Active Code Official Certifications (DOS Codes Division, weekly).
- NYSED Office of the Professions (architects, PEs): no open roster on data.ny.gov (catalog searches for architect, professional engineer, "Office of the Professions" found nothing). Lists go through FOIL (foil@nysed.gov) with fees quoted on request. The api.nysed.gov/rosa/V2 endpoints back the OP lookup UI and are not a published open-data API, so I did not use them. Not viable.

---

## PARTIAL / CONDITIONAL

- **Ohio: data.ohio.gov "State of Ohio Licensure - Individual"** (dataset id fd9f9671-698f-4fa9-a2cc-2ea61fda266d; page https://data.ohio.gov/wps/portal/gov/data/view/state-of-ohio-licensure). There is also a Business counterpart, id c4dac359-5132-4fcd-b8bd-19b0c15c31e2.
  - Covers eLicense Ohio's boards. Third-party reports say 24 boards, which would include Architects Board, Engineers & Surveyors, OCILB and likely Real Estate (UNVERIFIED).
  - The page says "Update Frequency: Daily". The anonymous versions API (`/apigateway-secure/data-portal/data-sets/<id>/versions`, cookie from the page only) lists one version, "Individual Licenses", dateAdded 2026-02-06, file `eLicense_Individual.csv`, `isVisible:false`. So the latest file may be 9 months old.
  - Contact: DAS.eLicense.Data.Requests@das.ohio.gov.
  - A third party reports 2.3M+ rows and download errors. Size, columns and terms are all UNVERIFIED, because my signed-URL request was blocked by this session's permission classifier.
  - Worth a manual browser check.
- **Ohio OCILB roster generator** (electrical, HVAC, hydronics, plumbing, refrigeration contractors), https://elicense4.com.ohio.gov/Lookup/GenerateRoster.aspx.
  - Labelled "(No Fee Required)". Output is Excel or text.
  - It is not a static file: you generate it through an ASP.NET form, then fetch it from DownloadRoster.aspx (currently "no rosters available").
  - Format UNVERIFIED. Ohio has no state general or residential contractor licence.
- **Oregon Real Estate Agency roster generator**, https://orea.elicense.micropact.com/Lookup/GenerateRoster.aspx.
  - Rosters marked "(No Fee Required)": "Active Individuals", "Inactive Individuals", "Active Businesses" and others.
  - Needs an ASP.NET postback; my attempt was blocked by the permission classifier. Format, columns and terms UNVERIFIED.
- **Rhode Island CRLB quarterly list**: https://crb.ri.gov/sites/g/files/xkgbur711/files/2026-10/CRLB%20Quarterly%20List%20of%20Contractors%206.1.26%20to%208.31.26.xlsx
  - 373,069 B, Last-Modified 2026-10-20, 2,420 rows.
  - Only applications completed in that quarter: new registrations and renewals for 6/1–8/31/26. Not a full roster, because registrations run 2 years.
  - Columns: Record # (e.g. GC-18495), Record Type, Record Status ("Complete"), First/Last Name, Expiration Date (Excel serial), Company, address, phone, email.
  - Types: residential/commercial registration 2,367; underground utility 24; commercial roofer 17; home inspector 7; pump installer 2; well driller contractor 1; water filtration 2.
  - Live test: `GC-18495 | Contractor's Residential and Commercial Registration | Complete | exp 2027-06-01 | (name removed)`
  - No terms on the page. Useful only as a delta feed.
  - RI design professionals (architects, PEs; bdp.ri.gov) link "Generate a Roster" to the DBR Tyler portal https://ridbrprod.state-reg-eastern.tylerapp.com/portal/public/online-reports. It is a JavaScript app; free or not and format are UNVERIFIED.
- **Indiana PLA eVerification API** (https://www.in.gov/pla/license/verification-api/). Free per-licence lookup by licence number.
  - Returns License_Number, License_Type, License_Status, Expiration_Date, names and discipline_flag.
  - Credentials are emailed on request ((a named staff member at the Indiana PLA)). The page states it is "for businesses and organizations that need to confirm the licensure status of their employees, contractors, or facilities".
  - No fee or terms stated (UNVERIFIED).
  - Bulk lists are paid: $150 for the first record + $10 per 1,000 (https://www.in.gov/pla/license/download-license-files).

## NOT VIABLE
- **WA DOL** (real estate, architects, engineers): data.wa.gov has only counts (`a2n7-rij5`), transactions and a 2021 Asotin-county sample. DOL page https://dol.wa.gov/pa/node/386: "Lists of licensed professionals are available only to approved educators or associations"; engineer lists are public (RCW 18.43.035) but by request at $60/hour.
- **WA L&I individual electrician/plumber certificates**: no open dataset; lookup only.
- **OSBEELS** (OR engineers) and **OR Board of Architect Examiners** (oregon.gov/osbae): lookup only (MyOSBEELS); no roster found.
- **Ohio Division of Real Estate**: moved to the eLicense LPI portal (Oct 2025); no public roster found apart from the data.ohio.gov dataset above.
- **Pennsylvania** (PALS, all boards): lists are sold ($0.005 per licensee statewide, Excel; ra-listrequest@pa.gov). data.pa.gov `fwj2-whnj` holds only county counts (2022). The AG HIC registry (hic.attorneygeneral.gov) is lookup only.
- **NJ real estate (DOBI)**: lookup only.
- **Maryland** (MHIC, Real Estate Commission, architects, PEs): Labor "Licensing Queries" lookup only; nothing on opendata.maryland.gov.
- **Massachusetts** (DOL/OPSI construction supervisors, OCABR HIC, real estate, trades): "Check a License" lookup or a public-records request (first 4 hours free, then up to $25/hour). No data.mass.gov Socrata domain.
- **Indiana** bulk: paid (see above).
- **Maine OPOR**: the ALMS query (pfr.maine.gov) offers a "downloadable file of the matching records", but only through the search UI, so using it would mean automating a lookup. The fee rule lists a register list on CD for $25.
- **New Hampshire OPLC**: list-compiling instructions at oplc.nh.gov/list-oplc-licensees-and-their-license-types return 403 (Akamai). They appear to use the forms.nh.gov/licenseverification search export (UNVERIFIED).
- **West Virginia Contractor Licensing Board** (wvclboard.wv.gov): no list or download; lookup only.
- **Alaska CBPL**: commerce.alaska.gov sits behind a DataDome bot challenge (403 "Please enable JS"), including /cbp/DBDownloads/ProfessionalLicenseDownload.CSV. Search results say the CBPL search page lets users download licence lists (UNVERIFIED, could not reach). Bot-gated, so treated as not viable for automated use. A manual browser check is worthwhile because it may be free.
- **Hawaii PVL**: List Builder (https://mypvl.dcca.hawaii.gov/list-builder/) is paid: "0-100 Records $5.00 / 101+ Records $.05/record". opendata.hawaii.gov has only an HTML link to the PVL search.
