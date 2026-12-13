# Batch A: state licence open-data check (WI, MN, UT, ID, MT, NC, TN, SC, GA, KY)

Researched 2026-11-07. I probed official pages with curl or urllib, plus WebSearch and WebFetch where a site blocked scripted clients. I did not automate any lookup pages and did not bypass any bot walls.
Downloads are in `research\dl\batchA\` (mn_dli\ holds the one data file; pdf\ holds the order forms).

## Bottom line

Only **one** viable free, machine-readable source in this batch:
**Minnesota DLI (Construction Codes and Licensing Division): a nightly CSV/ZIP export of every licence it issues.**
The other agencies offer a lookup page only, sell paid lists, require a request form or account, or sit behind a CAPTCHA or bot wall (details below).

---

## VIABLE: Minnesota, Department of Labor and Industry (DLI), Construction Codes and Licensing Division

- **Kinds covered:** builders and trades. These are residential building contractors, remodelers and roofers (and their qualifying individuals), electrical (contractors, masters, journeyworkers and others), plumbing (contractors, masters, journeyworkers), water conditioning, high-pressure piping, boiler, elevator, building officials, manufactured structures, and the mechanical contractor bond.
  - **Not covered:** real estate (Commerce), architects and PEs (AELSLAGID), well drillers (MDH) and septic installers (MPCA).
  - Minnesota has no state HVAC licence. HVAC is the "Mechanical Contractor Bond" plus HPP or plumbing.
- **Page:** https://www.dli.mn.gov/license-and-registration-lookup ("Download license, bond, certification and registration data")
- **Files:**
  - **All in one:** https://secure.doli.state.mn.us/ccld/data/MNDLILicRegCertExport.zip. ZIP, 11,127,957 bytes, Last-Modified Sat 07 Nov 2026 11:30:18 GMT. It holds one CSV, `LIC_SNAP_11_07_2026.csv` (51.5 MB).
  - **Per category:** `https://secure.doli.state.mn.us/ccld/data/MNDLILicRegCertExport_<X>.csv`, where X is one of Boiler, Building_Officials, Contractor_Registrations, Continuing_Education, Electrical (22.1 MB), Elevator, High_Pressure_Piping, Manufactured_Structures, Mechanical_Contractor_Bond, Plumbing (7.1 MB), Residential_Contractors (12.2 MB) or Water_Conditioning. All show Last-Modified 07 Nov 2026 around 10:32 GMT.
  - **Note:** the all-in-one ZIP does not include `Contractor_Registrations` (independent-contractor registrations, prefix `IR`, 4.5 MB). That file has the same columns.
- **Cadence:** "The file is updated nightly" (agency page). Last-Modified confirms today's date.
- **Format:** CSV with a header row and quoted fields. It is mostly UTF-8 but has some non-UTF-8 bytes, so decode as cp1252 or latin-1. Delimiter is a comma.
- **Rows:** 260,053 in the ZIP CSV (all historical licences, not active only). `Lic_Number` is unique per row.
- **Columns:** Bus_Pers, License_Type, License_Subtype, Name, DBA_Name, Addr1, Addr2, City, St, Zip, Phone_No, Email_Address, Lic_Number, Status, Orig_Date, Exp_Date, Enforcement_Action (0/1), Renewal_in_Progress ("" or "Yes").
  - Licence number is `Lic_Number`, status is `Status`, expiry is `Exp_Date` (MM/DD/YYYY), name is `Name` (plus `DBA_Name`). Type is `License_Type` plus `License_Subtype`.
- **Status values and counts:**

  | Status | Rows |
  |---|---|
  | Issued | 122,259 |
  | EXPIRED | 83,509 |
  | Expired | 35,221 |
  | LICENSED | 8,743 |
  | Voluntary Termination | 3,832 |
  | VOLUNTARY TERMINATION | 2,987 |
  | REVOKED | 1,236 |
  | ISSUED | 1,078 |
  | SUSPENDED | 621 |
  | Revoked | 305 |
  | Suspended | 233 |
  | Denied | 15 |
  | Withdrawn | 14 |

  - Agency note: "Current, active licenses or registrations will have a status of 'Issued.'"
  - **Gotcha:** the upper-case `LICENSED` rows are legacy, and all of them have Exp_Date of 2024 or earlier, so they are not active. Upper-case `ISSUED` rows (1,078) are almost all Boiler licences with a blank Exp_Date.
  - **Suggested rule:** active = `Status == "Issued"` and Exp_Date is today or later (or blank for Boiler `ISSUED`). Show `Renewal_in_Progress` and `Enforcement_Action` as flags.
- **Licence types that matter** (License_Type / License_Subtype, with number prefix):

  | Kind | Subtype (prefix) | Rows | Active ("Issued") |
  |---|---|---|---|
  | Builders | Residential Contractors / Residential Building Contractor (BC) | 15,372 | 10,974 |
  | Builders | Residential Remodeler Contractor | — | 429 |
  | Builders | Residential Roofer Contractor | — | 138 |
  | Builders | Manufactured Home Installer | — | 65 |
  | Builders | Certificate of Exemption (XB) | — | — |
  | Builders | Qualifying Builder (QB), Qualifying Remodeler (QC), Qualifying Roofer, Qualifying Installer | — | — |
  | Electrical | Class A Electrical Contractor (EA) | — | 2,640 |
  | Electrical | Class A Master Electrician (AM) | — | 6,748 |
  | Electrical | Journeyworker A Electrician (AJ) | — | 12,397 |
  | Electrical | Power Limited Technician (PL) | — | — |
  | Electrical | Technology Systems Contractor (TS) | — | — |
  | Electrical | Class B, Maintenance, Lineman, Satellite | — | — |
  | Plumbing | Plumbing Contractor (PC) | — | 1,607 |
  | Plumbing | Master Plumber (PM) | — | 3,450 |
  | Plumbing | Journeyworker Plumber (PJ) | — | 3,427 |
  | Plumbing | Restricted Master, Journeyworker or Contractor | — | — |
  | Plumbing | Backflow tester/rebuilder, Medical Gas | — | — |
  | Water Conditioning | Contractor, Master, Journeyworker | — | — |
  | HPP | HPP Contractor, Master HPP Pipefitter, HPP Journeyworker Pipefitter | — | — |
  | Mechanical | Mechanical Contractor Bond (MB) | — | 2,572 |

  - In the builders group, Certificate of Exemption (XB) means exempt, not licensed. The Qualifying subtypes are the individual qualifiers.
  - **Exclude** "Registered Unlicensed ..." (RE, RT, PA, RF, RC and others; apprentice-like registrations), "Registered Electrical/Plumbing Employer", CE Sponsor, Boiler engineer classes and building officials, unless wanted.
- **Live test** (rows from today's file; names reduced to initials; no address, phone or email):
  - `BC139567` | Residential Contractors / Residential Building Contractor | Issued | orig 06/23/1998 | exp 03/31/2028 | business, initials JCOSPI | enforcement 0
  - `EA646309` | Electrical / Class A Electrical Contractor | Issued | exp 02/29/2028 | business TMEI
  - `PM068235` | Plumbing / Master Plumber | Issued | exp 12/31/2026 | person C.E.H.
  - `PC701646` | Plumbing / Plumbing Contractor | Issued | exp 12/31/2027 | business MPOALL
- **Terms:**
  - No dataset-specific licence or terms were found. DLI site disclaimer (https://www.dli.mn.gov/about-department/about-dli/disclaimer), verbatim: "The Minnesota Department of Labor and Industry website is provided as a free resource of information concerning and promoting Minnesota's rules and regulations for its work and living environments. To the best of the agency's knowledge, the information contained within this site is accurate and timely; however, official printed documents always take precedence. The information provided on this site can change at any time without notice."
  - No restriction on commercial use, no fee and no request form. Public under the MN Government Data Practices Act (UNVERIFIED legal reading).
- **PII caution:** the file includes Phone_No, Email_Address and home addresses for individuals. Store only the number, type, status, dates and name.

---

## NOT VIABLE (one line each)

### Wisconsin (DSPS: dwelling contractors, electrical, plumbing, POWTS, real estate, architects, PEs)
- **Paid list.** "List Request Purchasing System" at https://license.wi.gov/s/list-request. Prices: "$15 initial fee per license type, $4 per 1,000 records, $2,000 max"; free only to government agencies.
- Source page: https://dsps.wi.gov/credentialing/order-list-of-credentials/. Otherwise there is a lookup only (https://licensesearch.wi.gov, not probed).

### Minnesota (Commerce: real estate)
- **Paid list.** Commerce's data-practices page says licensee lists are ordered through the Minnesota Bookstore "Mailing List Services" (Dept. of Administration), not by data request. Otherwise a lookup only.
- mn.gov is behind a Radware bot wall (validate.perfdrive.com) for scripted clients, so I relied on search snippets. UNVERIFIED in detail.

### Minnesota (AELSLAGID: architects, PEs)
- **Lookup only.** "Find a Licensee" lookup (mn.gov/aelslagid/roster.html); no bulk file found.
- The site is behind the Radware bot wall. UNVERIFIED.

### Utah (DOPL: contractors, electricians, plumbers, architects, PEs)
- **Paid list.** https://secure.utah.gov/datarequest/professionals/index.html: "Minimum $5.00 search fee includes first 200 records. Each additional record is $.03. Full List price $0.01 per record."
- Fields: name, licence type, number, status, issue and expiry dates.
- Utah real estate (Division of Real Estate) was not in scope.

### Idaho (DOPL, which now includes the former Building Safety trades, the engineers board and IREC)
- **No static file.** The homepage links "Get a List of Licensees" at https://edopl.idaho.gov/OnlineServices/?link=PubListSearch. This is a JavaScript/cookie Gentax "FAST" web app (list builder), not a static file, so I did not drive it.
- It is UNVERIFIED whether its export is free.
- Older per-board "mailing list" order forms charge $20 to $50 (search snippet). The old roster URL ipels.idaho.gov/rostdown.php no longer resolves (DNS fails).

### Montana (DLI Business Standards Division: construction contractor registration, electrical, plumbing, Board of Realty, architects, PEs)
- **Request/account portal, not a static file.** BSD pages say "You can download a list of licensees by their license type from the ... Licensee Lookup System", which goes to the ebiz.mt.gov/POL (Accela, aca-prod.accela.com/pol) "Licensee Mailing List" record request.
- That is an Accela request flow, likely account-based. The fee is UNVERIFIED.
- ebizws.mt.gov/PUBLICPORTAL returns a WAF "Request Rejected" page to scripted clients and to WebFetch.

### North Carolina: General Contractors (NCLBGC)
- **Lookup only.** portal.nclbgc.org/Public/Search; no list or roster offered on nclbgc.org (it blocks curl with HTTP 403; checked via WebFetch).

### North Carolina: Electrical Contractors (NCBEEC)
- **Paid list.** "Licensee Listing" of all active electrical contractors, emailed as .csv, "FEE: $50.00", ordered by form (https://www.ncbeec.org/wp-content/uploads/2023/07/Licensee-Listing-Order-Form_2023.pdf).

### North Carolina: Plumbing, Heating and Fire Sprinkler board (nclicensing.org)
- **Lookup only.** public.nclicensing.org/Public/Search; no list offer found.

### North Carolina: Real Estate Commission
- **Paid list.** ncrec.gov/OrderForm: data subscription "$250" per year (licensee, firm, trade-name and affiliation lists), or one-off paid rosters. Download links expire after 7 days.

### North Carolina: Board of Architecture
- **Paid list.** "Mailing List Purchase Form, Fee $25 each", Excel by email, cheque by post (https://www.ncbarch.org/wp-content/uploads/2025/02/Mailing-List-Purchase-Arch-RID.pdf).

### North Carolina: Engineers and Surveyors (NCBELS)
- **Lookup only.** memberbase.com search; no roster download found.

### Tennessee (Commerce and Insurance: contractors, real estate, AE board)
- **Lookup only.** tn.gov "Downloadable Reports" sends Regulatory Boards data to https://search.cloud.commerce.tn.gov/ (a Next.js lookup app) and, "For more specific information please submit an open records request."
- An ArcGIS copy titled "Home Inspectors and Home Improvement Contractors List" (owner TennesseeHealth) is a 2020 snapshot, so it is stale and not from the licensing agency.

### South Carolina (LLR: contractors, residential builders, real estate, architects, engineers)
- **Paid and signed form.** "a roster by Board of its active licensees upon request ... attach a check for $10 for each roster requested". The signed Statement of Compliance cites the SC Family Privacy Protection Act, which bars using the data for "commercial solicitation".
- "Bulk License Verification" (eservice.llr.sc.gov/OnlineVerificationBulk) needs a login and has reCAPTCHA. The lookup is at verify.llronline.com.

### Georgia (SOS Professional Licensing Boards: architects, engineers, the Construction Industry board's residential/general contractors and electrical, plumbing and conditioned-air trades)
- **Paid roster.** Roster by request with payment by cheque or money order. Statute O.C.G.A. 43-1-2 allows a fee to cover costs; the amount is UNVERIFIED.
- sos.ga.gov returns HTTP 403 to curl and WebFetch.

### Georgia: Real Estate Commission (GREC)
- **Paid database.** grec.state.ga.us/database-orders: CSV "can only be purchased from our secure website using a credit card"; NO REFUNDS. Price not shown.

### Kentucky: Housing, Buildings and Construction (electrical, plumbing, HVAC, fire protection)
- **Lookup only.** ASP.NET postback search at dhbc.ky.gov/Search/HBC_List_Licensees.aspx.
- Kentucky has no statewide general-contractor licence (UNVERIFIED, from general knowledge).

### Kentucky: Real Estate Commission (KREC)
- **Lookup only.** Per-licensee detail pages on oop.ky.gov; no bulk file found.

### Kentucky: Engineers and Land Surveyors (KBELS)
- **reCAPTCHA.** "Download a complete list of our current licensees" (elsweb.kyboels.ky.gov/kweb/Searchable-Roster-Report) is gated: "The ReCaptcha field is required".

### Kentucky: Board of Architects
- **Lookup only.** Roster search at secure.kentucky.gov/boaRosterSearch; no bulk file found.

## Notes
- Socrata catalog checks found no licensing datasets for these states. ArcGIS Online search found nothing from the licensing agencies themselves.
- Some state sites reset Python urllib TLS connections but answered curl. Several sites (mn.gov, sos.ga.gov, nclbgc.org, ebizws.mt.gov) block scripted clients outright.
