# Free parcel sources for Havenland: Missouri, Illinois, KS, IA, KY, SD (researched 2026-11-07)

Every row below answered the app's own query live on 2026-11-07:
`/query?geometry=<lon>,<lat>&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=*&returnGeometry=true&outSR=4326&f=geojson`
at the county's Census interior point (TIGERweb INTPTLAT/LON), or within about 2 km of it. Nothing needed a token.
- n: feature count. edit: the layer's last edit date (editingInfo), "-" if the server doesn't report one.
- "Owner fields" are listed only so they can be left out. Many layers also carry mailing address, sale price, buyer and seller.
- Terms: unless a row says otherwise, the service and its ArcGIS Online item state no terms at all (blank licenseInfo, accessInformation and copyrightText). The county websites' own disclaimers were NOT checked (unverified).
- GDITAdmin is a nationwide catalogue account that only indexes a county's own server; it is not the host.
- Scripts that produced this are in tools/ next to this file; raw probe output is in data/.

## Missouri (new; not already in county_parcels.py)

| County | Layer URL | n | edit | SR | parcel no. | acres | owner fields (exclude) | host / flags |
|---|---|---|---|---|---|---|---|---|
| Cape Girardeau | https://maps.semogis.com/server/rest/services/CapeGirardeau_CO/CapeCo_PublicBase/MapServer/1 | 37251 | - | 102696 | PIN | LEGAL_ACRE / Main_Acres (both 0 in sample; CALC_ACRE is GIS-computed, so acres may read unknown) | Main_Name, Main_Addre | SEMO RPC (same server as Iron/Madison/Perry/Scott/St. Francois); copyright "SemoRPC" |
| Washington | https://maps.semogis.com/server/rest/services/Washington_CO/WashingtonCo_Assessment/MapServer/0 | 26764 | - | 102696 | PIN | deedacres, GROSS_ACRE | NAME1, NAME2, CONAME*, ADDRESS*, MAILTO_* | SEMO RPC; copyright "Washington County Assessor" |
| Cole | https://www.midmogis.org/server/rest/services/ColeCO/Public_Parcel/MapServer/0 | 35734 | - | 102697 | PID / ParcelNumber | ACRES (looks GIS-computed; check) | Owner1, Owner2, OwnerAddress*, OwnerMail* | Jefferson City / Cole County server |
| Buchanan | https://services1.arcgis.com/VRLYGFxRjcY4tEg3/arcgis/rest/services/TaxParcels/FeatureServer/32 | 40135 | 2026-06-12 | 3857 | PROPERTY_NUMBER | GROSS_ACRES (StatedArea text "11.30 Ac") | Name, OWNER1_ID, NAME1.. | City of St. Joseph GIS, whole county. Alt: the county's own County_Parcels (services2.arcgis.com/wTcQ72xtx5Lnk2YJ/.../County_Parcels/FeatureServer/0), which holds only 7,870 rural parcels |
| Callaway | https://services6.arcgis.com/PkSd5H4bF0wttE05/arcgis/rest/services/Parcels/FeatureServer/2 | 26046 | 2026-04 | 102697 | parcelid | ACRES | OWNERNAME, ADDRESS, MAILTO_*, BUYER, SELLER | City of Fulton engineering (account engineer_fulton) |
| Christian | https://gis.ozarkmissouri.gov/hosting/rest/services/Layers/PARCELS_COUNTY/FeatureServer/0 | 43347 | - | 102697 | parcel_no / pid_1 | acres | name, address1, address2 | City of Ozark |
| Lafayette | https://services5.arcgis.com/9Z9r3rLUCq0SjsRb/arcgis/rest/services/Parcels_LafayetteMO/FeatureServer/0 | 22903 | 2026-07-17 | 3857 | FormatPIN | LANDACRES | DEEDHOLDER, Deed_Holde, MAPNAME, ADDRESS*, MAILTO_* | VENDOR COPY: account of an inspection-software firm ("evsketchinspect"); ask the county |
| Osage | https://services2.arcgis.com/bHCR7EW2rtRWmtnn/arcgis/rest/services/OsageCo_Parcels/FeatureServer/0 | 11571 | 2026-09-11 | 102697 | PARCELPIN | DEEDED_ACR | DEED_HOLDE, MAILTO_*, BUYER, SELLER | Osage County 911 |
| Saline | https://services5.arcgis.com/UBmWJoPi1Hv4I6Qk/arcgis/rest/services/Saline_Parcel_Poly/FeatureServer/27 | 15969 | 2026-02-07 | 3857 | PARCEL_ID | GROSS_ACRE | NAME1, NAME2, CONAME*, ADDRESS*, MAILTO_* | Saline County E911 GIS |
| Shannon | https://services5.arcgis.com/Vn2AABxp7qIdWLwq/arcgis/rest/services/ShannonData_gdb/FeatureServer/5 | 10457 | 2024-08-19 | 3857 | parcel | deedacres (0 in sample) / mapacres | ownername, add1, add2 | personal account "michaelwitt1975" (also hosts Bollinger and Greene data): unofficial; ask the county |
| Webster | https://services5.arcgis.com/Vn2AABxp7qIdWLwq/arcgis/rest/services/WebsterCoData/FeatureServer/2 | 22682 | 2025-03-11 | 3857 | parcel_no | acres | name, address1, address2 | same personal account as Shannon |
| Stone | https://services2.arcgis.com/yxqWib8HJGkXh9Vt/arcgis/rest/services/RealEstate/FeatureServer/3 | 35257 | - | 3857 | PARCEL_NUM | DeededAcre | Name, COName, Address, Addresstwo | Stone County 911 (sces911). Layer is named "parcel2015": currency unknown |
| Warren | https://services9.arcgis.com/cBq8sJQnlaTIjTBI/arcgis/rest/services/WarrenCoMO_parcels_051321/FeatureServer/7 | 26060 | 2024-02-29 | 26915 | PARCELPIN | DEEDED_ACR | OWNER_NAME, MAILTO_*, BUYER, SELLER | Warren County joint communications (911); data 2023-11 |
| New Madrid | https://services3.arcgis.com/4YDNe1fbBW9TMNTu/arcgis/rest/services/AGOL_Dunklin_County_MO/FeatureServer/3 | 14767 | 2024-02-28 | 26915 | PARCEL_ID | GROSS_ACRE | NAME1, NAME2, MAILTO_* | personal account "GlennK"; titled Dunklin but holds New Madrid; data 2022-04-28: stale and unofficial |

Missouri dead ends (2026-11-07):
- No statewide layer. MSDIS (msdis.missouri.edu) lists no parcel dataset.
- `gis.mo.gov/arcgis/rest/services/OA/FMDCrealEstate_allParcels` (catalogued as "Parcels - MO - Statewide") answers "Token Required". `FMDCrealEstate_StateOwnedParcels` is open but holds state-owned property only.
- Integrity GIS: `services.integritygis.com/arcgis/rest/services/Public` holds no county parcels, so the earlier "token only" finding stands.
- Ste. Genevieve: SEMO's open layer (SteGenevieve_CTY/SteGenevieveCTY_Assessment/MapServer/50) is the city only (3,612 parcels).
- Howell: `services5.arcgis.com/vlbfeUFWgxfykYSC/.../Howell_County_Parcels/FeatureServer/0` (City of West Plains) is anonymously EDITABLE (Create/Delete/Update), holds about 45 duplicate copies per point and covers only around West Plains. Do not use.
- City-only layers: Cass (Harrisonville), Johnson (Warrensburg), Phelps (Rolla), Nodaway (Maryville, 2016), Andrew (HDR, 19% of the county).
- Daviess and Douglas: the items catalogued on a 911 vendor's org now answer "Invalid URL".

Missouri count: 18 counties plus Camden already in the app, and 14 above → 33 of 115. All 14 answer. Allowing for the flags, 9 have a clean public-agency host: Cape Girardeau, Washington, Cole, Buchanan, Callaway, Christian, Osage, Saline and Warren. Stone is agency-hosted but may be stale. Lafayette, Shannon, Webster and New Madrid are unofficial copies.

## Illinois, Kansas, Iowa, Kentucky, South Dakota (best county-wide layer per county; generated by tools/table.py)
Flags: "vendor/third-party copy" means the owner account is a contractor or vendor, not the county: Magnasoft, Bruce Harris & Associates "REACH", Devnet, Pictometry, an inspection-software firm or a consultant. "stale" means last edited before 2024. The rows were picked automatically: check each before you add it.

| County, IL | Layer URL | n | edit | SR | parcel no. | acres | owner fields (exclude) | host / flags |
|---|---|---|---|---|---|---|---|---|
| Bond | https://services.arcgis.com/VbP0KHITyLTMBTy3/arcgis/rest/services/Parcels/FeatureServer/0 | 14491 | 2026-11-06 | 3436 | parcel_number | Acreage, gross_acres | Name, OwnerCity, OwnerState | JonUGIS17;  |
| Boone | https://maps.boonecountyil.org/arcgis/rest/services/Boone_Sales_Locator/Devnet_Parcels/MapServer/0 | 24334 | - | 3435 | pin, parcel_number | acreage_cr, acreage_pl | township_name, owner1_id, owner1_name | Belvidere_GIS;  |
| Brown | https://services1.arcgis.com/aHxsJXn8GAlRIIIg/arcgis/rest/services/Parcels/FeatureServer/2 | 5618 | 2026-11-03 | 3857 | PIN, ParcelID | ACREAGE, gross_acres | township_name, owner1_id, owner1_name | SRice05;  |
| Bureau | https://services7.arcgis.com/LiP3SciiR8VBXvcO/arcgis/rest/services/Parcel_BureauIL/FeatureServer/0 | 31875 | 2026-03-11 | 3857 | PIN, ParcelNumber | Acreage | PrimaryName, SubdivisionName, TownshipName | bureaucountysa;  |
| Christian | https://services.arcgis.com/Xn3XOQd1zDlYr9z7/arcgis/rest/services/Parcels/FeatureServer/0 | 24347 | 2026-11-03 | 3857 | ParcelNumber | RecordedAcres, CalcAcres | TwpName, PrimaryName, OwnerOccupiedExemption | christiancountyil;  |
| Clark | https://services5.arcgis.com/9Z9r3rLUCq0SjsRb/arcgis/rest/services/Clark_County_Parcels/FeatureServer/0 | 14147 | 2024-04-23 | 3857 | PIN, Parcel | Acreage, gross_acre | owner1_id, owner1_nam, owner1_add | dave.tenney_evsketchinspect; vendor/third-party copy |
| Clay | https://services.arcgis.com/4YineAQdtmx0tv46/arcgis/rest/services/Parcels_Clay/FeatureServer/0 | 15636 | 2024-02-16 | 3857 | ? | TSC_Acreage | TSC_Owner1, TSC_Owner1_Address | pabitra_Magnasoft; vendor/third-party copy |
| Clinton | https://services3.arcgis.com/gnvxvf9aoRBjW15Q/arcgis/rest/services/Parcel_Poly_ClintonIL/FeatureServer/0 | 27191 | 2026-11-02 | None | ? | NonFarmAcres, FarmAcres | TSC_Owner1, MailingAddress | SidwellGIS_ClintonIL;  |
| Coles | https://services2.arcgis.com/MgTN1xrZnaahv1AF/arcgis/rest/services/Web_Tax_Map_WFL1/FeatureServer/98 | 28949 | 2022-11-28 | 3857 | PIN, PIN_1 | ACREAGE, gross_acres | township_name, owner1_id, owner1_name | nspence; stale |
| Cumberland | https://services3.arcgis.com/wLNQBWR5Fy6KPoGg/arcgis/rest/services/Parcel_CumberlandIL/FeatureServer/0 | 11711 | 2026-10-16 | 3857 | PIN, parcel_number | Acreage, gross_acres | township_name, owner1_id, owner1_name | cumberlandcoil;  |
| De Witt | https://services.arcgis.com/4YineAQdtmx0tv46/arcgis/rest/services/Parcel_DeWittIL/FeatureServer/0 | 11146 | 2026-10-09 | 3857 | pin, ParcelNumber | Acreage, Acreage2 | PrimaryName, SubdivisionName, TownshipName | pabitra_Magnasoft; vendor/third-party copy |
| DeKalb | https://services7.arcgis.com/hEXJrPwm89CLXBYe/arcgis/rest/services/DeKalbIL_Parcels/FeatureServer/0 | 45418 | 2026-11-06 | 3857 | Parcel_Number | gross_current_acres | Owner, TaxBillMailedTo, MailingAddress | DeKalbGIS;  |
| Douglas | https://services3.arcgis.com/HXjsHxkFFcZquC8P/arcgis/rest/services/Parcels/FeatureServer/0 | 15498 | 2026-10-29 | 3857 | PIN, parcel_num | Acreage, gross_acre | owner1_id, owner1_nam, owner1_add | jasongoad;  |
| DuPage | https://gis.dupageco.org/arcgis/rest/services/DuPage_County_IL/ParcelsWithRealEstateCC/MapServer/0 | 337346 | - | 3435 | PIN | ACREAGE, ACRE_SOURCE | BILLNAME, BILLSTNAME, PROPNAME | Michael.Figuray_DuPage;  |
| Edgar | https://services5.arcgis.com/6VdFeKk2GI4rFk2D/arcgis/rest/services/Reach_Parcels/FeatureServer/0 | 18098 | 2026-09-15 | 3857 | ? | TotalAcres, NonFarmAcres | Name, SitusStreetName, MailingCode | dhasler;  |
| Edwards | https://services5.arcgis.com/anr3PwUmzQdlCbyr/arcgis/rest/services/REACHParcels/FeatureServer/0 | 7576 | 2026-11-03 | 3857 | PIN | GrossAcres, CalcAcres | OwnerName, SecondOwnerName, OwnerAddressLine1 | SheilaEC;  |
| Effingham | https://services5.arcgis.com/4aeqJB5xSs86LgEv/arcgis/rest/services/parcels/FeatureServer/0 | 23731 | 2026-10-22 | 3435 | PARCELID | GrossAcres, FarmAcres | Owner1Name, Owner2Name, OwnerOccup | jtharris74;  |
| Fayette | https://services.arcgis.com/4YineAQdtmx0tv46/arcgis/rest/services/Parcels_Soils/FeatureServer/0 | 21756 | 2024-03-05 | 3857 | ? | TSC_Total_Acres, TSC_NonFarm_Acres | TSC_Name1, TSC_Name2, TSC_Mailing_Address1 | pabitra_Magnasoft; vendor/third-party copy; purpose-built subset? check |
| Ford | https://services6.arcgis.com/rdrF6CgpwvNG5KF2/arcgis/rest/services/Parcels/FeatureServer/2 | 10691 | 2026-08-24 | 3857 | ParcelNumber | StatedGrossAcres, StatedHomesiteAcres | Taxpayer, MailingAddress, FirstOwnerName | pbruens;  |
| Franklin | https://services7.arcgis.com/gb3yKpyyBmugDAn1/arcgis/rest/services/Parcel_Franklin/FeatureServer/0 | 31515 | 2026-09-15 | 3857 | parcel_num, PIN | ACREAGE, gross_acre | owner1_id, owner1_nam, owner1_add | TPrice;  |
| Fulton | https://services7.arcgis.com/O9Z7JkIFFJ6nOIIq/arcgis/rest/services/Parcels/FeatureServer/0 | 27610 | 2024-05-13 | 3436 | PIN, parcel_num | GIS_Acreag, gross_acre | owner1_id, owner1_nam, owner1_add | JRussell_FultonCo;  |
| Greene | https://services1.arcgis.com/ivsyBnYvCqD5QZwO/arcgis/rest/services/REACH_Parcels_Greene/FeatureServer/2 | 12033 | 2024-11-21 | 3857 | ? | Acreage | SubdivisionName, TownshipName, OwnerName | aparkin_bruceharris; vendor/third-party copy |
| Grundy | https://maps.grundyco.org/arcgis/rest/services/CountyWebsiteMaps/CountyParcelsBaseLayer_SPIE/MapServer/0 | 27032 | - | 3435 | ? | Grundy_Master.SDEDATA.Parcel_Poly.ACREAGE, GrundyParcels.dbo.GISParcelsLegalDescriptionIncluded.DeedAcres | GrundyParcels.dbo.GISParcelsLegalDescriptionIncluded.taxname, GrundyParcels.dbo.GISParcelsLegalDescriptionIncluded.MailAddr1, GrundyParcels.dbo.GISParcelsLegalDescriptionIncluded.MailAddr2 | GDITAdmin (catalogue only; county server) |
| Hamilton | https://services3.arcgis.com/49YxBsMNEjT1wN6z/arcgis/rest/services/Parcels_Hamilton2/FeatureServer/0 | 10514 | 2026-09-23 | None | PIN, ParcelNumber | ACREAGE, NonFarmAcres | Name1, Name2, MailingAddress1 | cmhopfinger;  |
| Hancock | https://services6.arcgis.com/BN5dINZZvv0oeIev/arcgis/rest/services/Hancock_Parcel/FeatureServer/54 | 21182 | 2026-07-09 | 3436 | parcel_number | gross_acres, homesite_acres | Name, RECORD_NAME, township_name | giscenter_ext;  |
| Henry | https://services.arcgis.com/4YineAQdtmx0tv46/arcgis/rest/services/Parcel_Henry/FeatureServer/0 | 31949 | 2026-11-06 | 3436 | PIN, parcel_number | ACREAGE, gross_acres | owner_relationship, owner_name, owner_address1 | pabitra_Magnasoft; vendor/third-party copy |
| Iroquois | https://services6.arcgis.com/6FZQl5a5SiSFMv8P/arcgis/rest/services/Parcels/FeatureServer/0 | 28244 | 2026-09-03 | 3857 | ParcelNumber | Acres | Owner | mmccammon;  |
| Jackson | https://services2.arcgis.com/lNrzIHYICuzkgTNM/arcgis/rest/services/Parcels/FeatureServer/0 | 34208 | 2025-03-20 | 3436 | PIN, parcel_num | gross_acre, farm_acres | owner1_id, owner1_nam, owner1_add | cmccowan_Carbondale;  |
| Jasper | https://services3.arcgis.com/11E0zsJ2JyIebDzH/arcgis/rest/services/REACH_Parcels/FeatureServer/0 | 19053 | 2026-10-08 | 3734 | ? | gross_acres, homesite_acres | owner1_name, OwnerAddress, MailToAddress | tmatson1967;  |
| Jersey | https://services5.arcgis.com/4E4kKjeF2wUJQ8Fi/arcgis/rest/services/Parcel_JerseyIL/FeatureServer/0 | 14856 | 2026-07-18 | 3857 | PIN, parcel_number | Acreage, gross_acres | township_name, owner1_id, owner1_name | JerseyCountyGIS;  |
| Johnson | https://services2.arcgis.com/kVhBUtzgRFJZxuuX/arcgis/rest/services/JohnsonIL_Parcels_(1)/FeatureServer/0 | 12995 | 2026-02-16 | 3857 | PIN, Parcel | gross_acre, farm_acres | Name, owner1_nam, owner1_add | jmitchell_HMG;  |
| Kane | https://services1.arcgis.com/oRKmdBXD6EbdmVgJ/arcgis/rest/services/KaneCo_IL_Parcels/FeatureServer/0 | 187440 | 2026-11-03 | 3435 | PIN | RecordedAcreage | TaxName, MailingAddress, MailingAddress2 | KaneCountyILGIS;  |
| Kankakee | https://services2.arcgis.com/wtCeg7DiC1GyX2L9/arcgis/rest/services/Parcels_and_Subdivisions_AGOL/FeatureServer/0 | 54929 | 2026-08-04 | 6455 | parcel_number, pin | gross_acres, homesite_acres | owner1_id, owner1_name, owner1_address1 | k3gis_1;  |
| Kendall | https://maps.co.kendall.il.us/server/rest/services/Hosted/Parcels___Tax_District_Join/FeatureServer/0 | 59186 | - | 3435 | pin | - | - | GDITAdmin (catalogue only; county server); no acres field |
| LaSalle | https://gis.lasallecounty.org/arcgis/rest/services/TaxParcels/MapServer/0 | 72257 | - | 3857 | PIN | LOTACRES | TAXNAME, OwnershipPIN | LaSalleCoGIS;  |
| Lawrence | https://services2.arcgis.com/AtoBX9sHdZu4i3gx/arcgis/rest/services/Parcels/FeatureServer/0 | 14914 | 2026-10-02 | 3857 | ? | LandLotAcres, FarmAcres | Owner, BillingName | Lawrence51;  |
| Logan | https://services.arcgis.com/pPTAs43AFhhk0pXQ/arcgis/rest/services/Logan_County_Parcels/FeatureServer/1 | 18976 | 2026-10-08 | 3436 | parcel_number, PIN | gross_acres, homesite_acres | township_name, owner1_id, owner1_name | tcrpcgisadmin;  |
| Macoupin | https://services.arcgis.com/LYDdxoqTV7fw9teL/arcgis/rest/services/Reach_Parcels/FeatureServer/0 | 38001 | 2026-09-22 | 3857 | ParcelNumber | GrossAcres, HomesiteAcres | Owner, OwnerAddress, MailToAddress | acoe_macoupin;  |
| Marion | https://services8.arcgis.com/bcQYzj0jmLWRU0zq/arcgis/rest/services/REACH_Parcels/FeatureServer/0 | 33867 | 2026-11-04 | 3857 | PIN | gross_acres, homesite_acres | township_name, OwnerAddress, owner1_id | bhaadmin; vendor/third-party copy |
| Marshall | https://services.arcgis.com/4YineAQdtmx0tv46/arcgis/rest/services/Parcel_MarshallIL/FeatureServer/0 | 13244 | 2026-11-06 | 3857 | ParcelNum, PIN | Acreage, Acreage_1 | PrimaryName, SubdivisionName, TownshipName | pabitra_Magnasoft; vendor/third-party copy |
| McDonough | https://services1.arcgis.com/Ggva1SWphWGX4bb8/arcgis/rest/services/ParcelsRoads/FeatureServer/1 | 18197 | 2023-12-06 | 3436 | PARCELID, Parcel_no | Acreage, GIS_TEMP_AC | township_name, owner1_id, owner1_name | giscenter2; stale |
| McLean | https://services3.arcgis.com/ZntpsilxOye7y1YF/arcgis/rest/services/Parcels02192026/FeatureServer/0 | 71351 | 2026-02-19 | 3443 | PIN | DEED_AC, COMPUTED_AC | last_name, first_name | crystal.williams;  |
| Mercer | https://services1.arcgis.com/p5CKEkDVdYePfy0g/arcgis/rest/services/Parcel/FeatureServer/39 | 14012 | 2023-09-22 | 3436 | PIN, parcel_number | Acreage, gross_acres | township_name, owner1_id, owner1_name | mercercounty60; stale |
| Morgan | https://services3.arcgis.com/95PFahBF8eyGEfuc/arcgis/rest/services/TaxParcels/FeatureServer/0 | 22489 | 2026-07-02 | 3436 | pin | gross_acre | owner1_nam, owner1_add, owner1_csz | sla100;  |
| Piatt | https://services9.arcgis.com/OjHfU34Et3kVRT5y/arcgis/rest/services/IL_Piatt_County_Parcels_gdb/FeatureServer/0 | 4501 | 2025-02-26 | 3857 | PARCEL_ID | ACREAGE, CALC_ACREA | MUNI_NAME, OWNER, MAIL_NAME | Platte-River; vendor/third-party copy |
| Putnam | https://services6.arcgis.com/Z2F3lckKXNBvWQZU/arcgis/rest/services/Parcel/FeatureServer/1 | 7538 | 2026-11-05 | 3857 | ParcelNumber | TotalAcres, HomesiteAcres | OwnerName | (a personal ArcGIS account);  |
| Rock Island | https://services9.arcgis.com/6FnscPPlUa9DXXOk/ArcGIS/rest/services/Parcels/FeatureServer/0 | 65901 | 2026-11-04 | 3436 | PIN, parcel_number | GIS_acres_num, gross_acres | taxbill_name, owner1_name, owner1_address1 | PortByronAdministrator;  |
| Shelby | https://services6.arcgis.com/nVxsrc8f8eCUeWXM/arcgis/rest/services/REACH_Parcels/FeatureServer/0 | 21355 | 2026-11-01 | 3734 | ParcelNumber | Acreage | Name, PrimaryName, SubdivisionName | shelbycounty87;  |
| St. Clair | https://services3.arcgis.com/zlwh2vfgpx3iW3YR/arcgis/rest/services/Parcel_for_parcel_viewer/FeatureServer/0 | 148005 | 2026-11-06 | 3436 | PARCEL_NUMBER, PARCELID | Acreage | OWNER, TWPNAME, EE_NAME | gis_stclairco;  |
| Tazewell | https://gis.tazewell-il.gov/arcgis/rest/services/Hosted/Parcel_Fabric_Layers_Map/FeatureServer/2 | 68088 | 2026-11-05 | 3436 | pin2, pin | gross_acres, homesite_acres | owner3_name, mailto_name_id, owner2_csz | dhamm_TazewellCounty;  |
| Union | https://services5.arcgis.com/72ZZon8FQb6nYtKt/arcgis/rest/services/UnionIL_Parcels/FeatureServer/0 | 12741 | 2021-05-27 | 3436 | PIN, parcel_num | TotalAcres, gross_acre | owner1_id, owner1_nam, owner1_add | (a personal ArcGIS account); vendor/third-party copy; stale |
| Vermilion | https://services6.arcgis.com/am689ZyfXfdo9vCK/arcgis/rest/services/ReachParcels/FeatureServer/0 | 55059 | 2026-11-05 | 3857 | ? | GrossAcres, HomesiteAcres | Owner, OwnerAddress, MailToAddress | VerCoGIS;  |
| Wabash | https://services7.arcgis.com/d0oAi0xAdGJbaKk8/arcgis/rest/services/Parcels/FeatureServer/0 | 9917 | 2026-07-15 | 3857 | PIN, parcel_number | ACREAGE, gross_acres | Name, township_name, owner1_id | Wabash_Admin;  |
| Warren | https://services9.arcgis.com/RIfeUk3WiZQO2Wv1/arcgis/rest/services/Parcels_TaxRoll/FeatureServer/30 | 14136 | 2026-11-03 | 3436 | Parcel_Number | Gross_Acreage | Name, Township_Name, Owner_Occupied_Exemption | WARRENCOCCAOIL;  |
| Washington | https://services.arcgis.com/4YineAQdtmx0tv46/arcgis/rest/services/Parcel_WashingtonIL/FeatureServer/0 | 20510 | 2026-10-27 | 3418 | PIN, ParcelID | ACREAGE, Gross_Acreage | Township_Name, Owner_Occupied_Exemption, Owner_Name_1 | pabitra_Magnasoft; vendor/third-party copy |
| Wayne | https://services3.arcgis.com/uPUVi2srVxNIkSU7/arcgis/rest/services/Parcel_WayneIL/FeatureServer/0 | 20541 | 2026-11-03 | 3435 | PIN, ParcelID | Acreage, TotalAcres | SitusStreetName, MailingCode, Name1 | jodipoole-03;  |
| White | https://services.arcgis.com/4YineAQdtmx0tv46/arcgis/rest/services/Parcel1_WhiteIL/FeatureServer/0 | 20089 | 2024-11-21 | 3857 | PIN, ParcelNumber | Acreage, arcWhiteIL_DBO_ParcelPoly_Acrea | Primary_Owner, Primary_Owner_Address_1, Primary_Owner_Address_2 | pabitra_Magnasoft; vendor/third-party copy |
| Will | https://services.arcgis.com/fGsbyIOAuxHnF97m/arcgis/rest/services/Parcels_LY/FeatureServer/0 | 260483 | 2026-10-15 | 3857 | PIN | Acres | STREETNAME | howardkim77;  |
| Williamson | https://services.arcgis.com/1c5zzRZ19j1iEhtx/arcgis/rest/services/Ownership_Parcels/FeatureServer/0 | 50764 | 2025-09-04 | 3857 | pin | - | - | Ian.Smith_Pictometry; vendor/third-party copy; no acres field |
| Winnebago | https://rockgis.rockfordil.gov/arcgissvr/rest/services/Parcel_Ownership/MapServer/0 | 127964 | - | 3436 | PIN | - | LOPStreetName, LOPCommunityName, TownshipName | rockfordil; no acres field |
| Woodford | https://services1.arcgis.com/iOG1OLysrxLAswZi/arcgis/rest/services/Parcels_with_Devnet_Public_View/FeatureServer/36 | 26041 | 2026-10-14 | 3436 | PIN, ParcelID | Acreage, Gross_Acreage | Name, SubName, Township_Name | Admin_CP;  |

| County, KS | Layer URL | n | edit | SR | parcel no. | acres | owner fields (exclude) | host / flags |
|---|---|---|---|---|---|---|---|---|
| Atchison | https://services3.arcgis.com/gP4crPvPyCTHFhOo/arcgis/rest/services/AT24_Parcel/FeatureServer/0 | 9878 | 2026-10-02 | 3857 | PIN, PropertyNu | Acres | PartyName, StreetName | jfaris_atcoks;  |
| Butler | https://ww1.bucoks.com/bucogis1/rest/services/PublicOutreach/Parcels_Data_BldgLL_Condos/MapServer/0 | 35037 | - | 3420 | PID, PARCELNUM | ACRES, Acres_1 | Owner, Mail_Add1, Mail_Add2 | mschmidt_BuCoGIS;  |
| Chase | https://services7.arcgis.com/xXX4ENZCCWYAP7wG/arcgis/rest/services/Parcels_20260921/FeatureServer/0 | 4475 | 2026-10-14 | 3857 | PID | Acres | OWNER1, PrimaryOwner | Shaze_SPP;  |
| Cherokee | https://services.arcgis.com/Ub6GrrLa3v869JgO/arcgis/rest/services/CK_Parcels_AM/FeatureServer/0 | 15775 | 2019-10-23 | 3420 | ? | GIS_Acres | - | rsanderskc_uRSgis; vendor/third-party copy; stale |
| Clark | https://services9.arcgis.com/SNKdKyZwMZ9biVZU/arcgis/rest/services/Parcels/FeatureServer/0 | 3840 | 2026-05-05 | 3857 | PropertyNu | ACRES, TG_Acres | - | Jmccully31;  |
| Coffey | https://services6.arcgis.com/cdij5k796ilcvPYN/arcgis/rest/services/CF_Parcels/FeatureServer/0 | 8453 | 2026-10-06 | 3420 | PID, PARCELNUM | ACRES | - | ursgis_coffeycountyks; vendor/third-party copy |
| Cowley | https://services2.arcgis.com/duYcbdxVVOdnGdbq/arcgis/rest/services/Parcels/FeatureServer/0 | 21135 | 2026-10-09 | 3420 | PIN, PropertyNumber | AREA_ACRES, Acreage | OwnerName, OwnerAddr1, OwnerAddr2 | ksjosh82;  |
| Ellis | https://geodataportal.net/arcgis/rest/services/CityCountyData/MapServer/54 | 16061 | - | None | PARCEL_ID, PropertyNumber | TotalAgAcres, TotalAgAcresDR | OwnerName, MailingAddress1, MailingAddress2 | aleiker_hays;  |
| Ellsworth | https://services2.arcgis.com/cuBVqVP04yYSBGZ9/arcgis/rest/services/Enviromental_Parcels/FeatureServer/0 | 38720 | 2026-04-01 | 3857 | PID | Calc_Acre | OWNERNAME, OWNERADD, OWNERCITYS | drew.bean_sacoks; purpose-built subset? check |
| Ford | https://services7.arcgis.com/QfD34vvHtHcH5kGh/arcgis/rest/services/Parcels_/FeatureServer/2 | 16344 | 2026-08-12 | 3857 | Parcel_Num, ParcelID | Acres, Calc_acres | OWNER | jesicoghill;  |
| Harper | https://services6.arcgis.com/GKq4RnDdbsaLi3mo/arcgis/rest/services/Parcels/FeatureServer/0 | 7216 | 2025-10-14 | 3420 | PID | Acres | OWNER1, PrimaryOwner | HarperGIS;  |
| Harvey | https://services2.arcgis.com/NYSVwQ7Ci1T1U8La/arcgis/rest/services/HV_Parcels_CRS2/FeatureServer/0 | 19367 | 2026-11-06 | 3857 | TaxID, PropertyNu | Acres, AgAcres | PriOwnerNa, MailAddr1, MailAddr2 | HarveyGIS;  |
| Jackson | https://services9.arcgis.com/Q6wTdPdCh608iNrJ/arcgis/rest/services/Delaware_Parcels_JustPriorityareas/FeatureServer/0 | 15920 | 2026-08-12 | 26914 | PIN, PIN_1 | Acres, ACRES_1 | OWNER, OWNER1, PrimaryOwner | michael.pegg.kdhe; vendor/third-party copy; purpose-built subset? check |
| Jefferson | https://www.jfksgis.us/server/rest/services/BaseLayers/DataShare/FeatureServer/0 | 15515 | - | 3419 | PID, PropertyNumberSearch | Acres_1 | PartyName_1 | jfcogis;  |
| Leavenworth | https://services9.arcgis.com/YvdlPN5z971EmeG3/arcgis/rest/services/Parcel_Boundaries/FeatureServer/0 | 33587 | 2026-10-30 | 3419 | PID, PARCELNUM | ACRES | OwnerName, MailAddr | lvcoks;  |
| Lincoln | https://services2.arcgis.com/cuBVqVP04yYSBGZ9/arcgis/rest/services/Enviromental_Parcels/FeatureServer/0 | 38720 | 2026-04-01 | 3857 | PID | Calc_Acre | OWNERNAME, OWNERADD, OWNERCITYS | drew.bean_sacoks; purpose-built subset? check |
| Lyon | https://services8.arcgis.com/dw5aksXsLRAhbdxH/arcgis/rest/services/Lyon_County_Parcels/FeatureServer/0 | 17248 | 2026-05-27 | 3420 | PID, PARCELNUM | ACRES | - | kcherry_lyoncountyks;  |
| Marshall | https://services9.arcgis.com/Q6wTdPdCh608iNrJ/arcgis/rest/services/Parcels_Tuttle_JustTA/FeatureServer/0 | 11565 | 2026-08-13 | 26914 | PID, ParcelNum | Acres | OWNER1, Party_Name, PrimaryOwner | michael.pegg.kdhe; vendor/third-party copy; purpose-built subset? check |
| McPherson | https://services8.arcgis.com/5ehLV5DLlzhyV3k5/arcgis/rest/services/Utility_Parcels/FeatureServer/0 | 18478 | 2026-04-16 | 6469 | ? | Area_Acres | - | dmoos_mcphersonco;  |
| Miami | https://services2.arcgis.com/IJM1QLosMYV3LhT5/arcgis/rest/services/Property_mico_MI2_2023/FeatureServer/1 | 15266 | 2023-12-07 | 3857 | PID, PARCELNUM | ACRES, oTotAcres | OwnerName, MailAddr | jdowns73; stale |
| Mitchell | https://services5.arcgis.com/Acs1p0HMMkJAKf35/arcgis/rest/services/MC_PARCEL/FeatureServer/1310 | 7573 | 2026-11-02 | 3419 | PIN, PARCEL_NUMBER | ACREAGE, vproplevel_TotAgAcres | PartyName | clintoffutt;  |
| Nemaha | https://services3.arcgis.com/6xqgnnfHDAKxg22k/arcgis/rest/services/NM_Parcels/FeatureServer/0 | 8771 | 2025-01-17 | 3419 | PID, PARCELNUM | ACRES | - | ursgis_nemahacountyks; vendor/third-party copy |
| Osage | https://services9.arcgis.com/vyfEIyeUgm6rTXSN/arcgis/rest/services/OS_Parcels/FeatureServer/0 | 12446 | 2022-09-06 | 3420 | ? | GIS_Acres | - | oscoks; stale |
| Pottawatomie | https://services6.arcgis.com/Zt2LWLYlpbYKRPfg/arcgis/rest/services/CoparcelO/FeatureServer/0 | 17475 | 2026-10-23 | 3857 | PARCEL, PID | CALC_ACRE, CALCACRE | OWNER1, OWNER2, MAIL_ADD | StGeorgeCity;  |
| Reno | https://services6.arcgis.com/Z4v2bMJenWjCbO4R/arcgis/rest/services/Reno_County_Tax_Unit_Review_2021/FeatureServer/1 | 35384 | 2021-01-15 | 3857 | PIN, PARCEL_ID | ACRES | OWNER1 | york.schweder_Reno; purpose-built subset? check; stale |
| Riley | https://services.arcgis.com/rFQQFFw3jz8ox3VY/arcgis/rest/services/UDO_Parcels_AGOL_Publish/FeatureServer/0 | 24773 | 2020-03-12 | 3419 | PID, ParcelNum | ACRES | Party_Name | chmiel_cityofmhk; stale |
| Russell | https://services5.arcgis.com/5NbddYUowSG4eci6/arcgis/rest/services/Parcels_2025_Public_view/FeatureServer/147 | 7937 | 2026-06-09 | 3419 | ? | - | - | mkoetkemeyer; no acres field |
| Saline | https://services2.arcgis.com/cuBVqVP04yYSBGZ9/arcgis/rest/services/Parcels_1/FeatureServer/0 | 27041 | 2026-11-03 | 3857 | PID | Calc_Acre, CLACRE | Name, OWNERNAME, OWNERADD | marina.king_sacoks;  |
| Sedgwick | https://services7.arcgis.com/McLat6HlPl45bNBv/ArcGIS/rest/services/Sedgwick_County_Land_Records/FeatureServer/4 | 241705 | 2026-11-06 | 3420 | PIN | ParcAcresC | - | ValleyCenterGIS;  |
| Seward | https://services6.arcgis.com/nRkmtZHjCBp13izw/arcgis/rest/services/ParcelsDec122023/FeatureServer/3 | 10368 | 2024-02-14 | 3857 | PID, PARCELNUM | ACREAGE | OWNER | Liberalwater;  |
| Shawnee | https://services2.arcgis.com/2XE514jeVQMWNKHX/arcgis/rest/services/Parcels/FeatureServer/0 | 76561 | 2023-08-31 | 3857 | PIN | ACRES | - | michael.campbell_sncoks_gis; stale |
| Sumner | https://services6.arcgis.com/1T9VnnU2vFIMRmpS/arcgis/rest/services/SU_Parcels/FeatureServer/0 | 18153 | 2026-10-14 | 3420 | PID, PARCELNUM | GIS_Acres | - | sucoks;  |

| County, IA | Layer URL | n | edit | SR | parcel no. | acres | owner fields (exclude) | host / flags |
|---|---|---|---|---|---|---|---|---|
| Benton | https://wfs.schneidercorp.com/arcgis/rest/services/BentonCountyIA_WFS/MapServer/0 | 18210 | - | 3417 | PARCELID, PARCEL | CMSGROSSAC | DEEDHOLD, MAILNAME, MAILADDR1 | BTurnis;  |
| Black Hawk | https://services5.arcgis.com/ya62ECiavqTkK0wv/ArcGIS/rest/services/ParcelFabricPublished_gdb/FeatureServer/15 | 76143 | 2026-11-04 | 3417 | PIN, ParcelID | acres | Name, deedholder, deedhold_1 | CityOfHudson;  |
| Buchanan | https://services2.arcgis.com/tYzMC5F5v21mpREX/arcgis/rest/services/Parcels_20170116/FeatureServer/0 | 21060 | 2017-01-17 | 3857 | PIN, PARCEL | Acreage, GROSS_ACRE | NAME_TYPE, DEED_NAME, CONT_NAME | esinnott1; stale |
| Butler | https://services9.arcgis.com/jIUaDZdgfolKpFKx/arcgis/rest/services/Parcels_Backfilled/FeatureServer/0 | 14044 | 2026-06-01 | 26975 | ? | LandAcres, Acres | Name | SchneiderSA_Butler; vendor/third-party copy |
| Carroll | https://services.arcgis.com/MDnKSa5jEPrGeZAc/arcgis/rest/services/ParcelPoly1/FeatureServer/0 | 22355 | 2025-09-02 | 3857 | PIN, ParcelID | NONAGACRES, AGTAXACRES | MAPNAME, DEEDNAME, MAILTO_ADD | Sarah_CarrollCountyGIS;  |
| Cedar | https://services.arcgis.com/PFvIQefqmvWD9XbB/arcgis/rest/services/Cedar_County_IA_Parcels_and_Muni/FeatureServer/1 | 19901 | 2023-03-28 | 3418 | PID, PARCELPIN | acresgis, ACRES | DEEDHOLDER, MAILTO_CON, MAILTO_ADD | clarenceia; stale |
| Cerro Gordo | https://services7.arcgis.com/qyyoWTywHfayX67L/arcgis/rest/services/Tax_Parcels_Feature_Service/FeatureServer/0 | 32851 | 2026-11-03 | 3857 | PARCELID | Tyler_DeededAcres, Tyler_FullAcres | Tyler_Deed_Holder, Tyler_Deed_Holder_2, Tyler_Deed_Holder_3 | Cerro_Gordo_GIS;  |
| Chickasaw | https://services6.arcgis.com/gTVQjOemHjQpAWul/arcgis/rest/services/Parcels/FeatureServer/0 | 10009 | 2025-08-01 | 3857 | ParcelNum | - | OwnerName | nh_pwd; no acres field |
| Clayton | https://services2.arcgis.com/F0eFMri3OWS05kGc/arcgis/rest/services/Parcels_Old/FeatureServer/0 | 32264 | 2025-04-30 | 3417 | PIN, ParcelNumb | Acreage, DeededAcre | OwnerName | jansonchrisj;  |
| Crawford | https://services.arcgis.com/4YineAQdtmx0tv46/arcgis/rest/services/Parcel_CrawfordIA/FeatureServer/0 | 22787 | 2026-03-31 | 3857 | PIN, ParcelID | Acreage, NetAcres | OwnerName, SitusStreetName, SitusCityName | pabitra_Magnasoft; vendor/third-party copy |
| Dallas | https://services6.arcgis.com/z18ulWf4F9mAUjih/arcgis/rest/services/parcels_DallasCo1/FeatureServer/0 | 53150 | 2024-10-07 | 3857 | PARCELID, ParcelNumb | DeededAcre, NetAcres | OwnerName, MailOwnerN, MailAttent | Impact7G_Foubert;  |
| Decatur | https://services.arcgis.com/4YineAQdtmx0tv46/arcgis/rest/services/Parcel_Decatur/FeatureServer/0 | 16095 | 2026-06-05 | 3857 | PIN, ParcelID | Acreage, NetAcres | OwnerName, MailLine1, MailLine2 | pabitra_Magnasoft; vendor/third-party copy |
| Delaware | https://services2.arcgis.com/ozjL9SyfOUveN2Xq/arcgis/rest/services/DelCO_UNC_Parcels/FeatureServer/0 | 11355 | 2021-07-13 | 3857 | PIN, parcelid | EXEMPTACRE | STREETNAME, DEEDHOLD | dfox000; stale |
| Dickinson | https://services6.arcgis.com/XusgTLrcsuwzsI9l/arcgis/rest/services/Parcels2026_01/FeatureServer/0 | 26897 | 2026-01-23 | 3857 | ? | TOTACRES | DEEDHOLDER, MAILING, MAILING_1 | IGLSD;  |
| Dubuque | https://maps.cityofdubuque.org/arcgisweb2/rest/services/Hosted/Parcels_and_Addresses/FeatureServer/1 | 52942 | 2025-10-21 | 3417 | pin | exemptacres, netacres | ownername | nbreits;  |
| Floyd | https://services7.arcgis.com/FVmz1L0MP7r0hO4r/arcgis/rest/services/Parcels/FeatureServer/0 | 11631 | 2025-08-08 | 3417 | PARCELID | GROSSACRES, NETACRES | STREETNAME, DEEDHOLD, primary_owner | jwilladsen_gisfloydcoia;  |
| Guthrie | https://services6.arcgis.com/DhymC1m6OR9ucxj7/arcgis/rest/services/GuthrieParcels/FeatureServer/0 | 19531 | 2022-10-18 | 3857 | PID | - | deedhold | mgliem; stale; no acres field |
| Harrison | https://services9.arcgis.com/iERBXXD4hiy1L6en/arcgis/rest/services/Iowa_Qualified_Parcels/FeatureServer/0 | 7198 | 2026-04-05 | 3857 | PARCELNUMB | CalcAcres | COUNTYNAME, DEEDHOLDER | jcrhodes_civiclens; vendor/third-party copy |
| Jackson | https://services9.arcgis.com/MwhmgVod3RReV4Us/arcgis/rest/services/Parcels/FeatureServer/0 | 22056 | 2019-07-09 | 3417 | PIN | TaxableAcres, ExemptAcresWithLand | streetname, DEEDHOLD, Parcelname | jesstracy; stale |
| Jasper | https://services6.arcgis.com/LBWxjYS96OaeV3BT/arcgis/rest/services/2024_02_20_Review_Existing_MCS_Watersheds_Parks___Trails_WFL1/FeatureServer/13 | 300856 | 2024-02-21 | 3857 | ParcelID, PARCELS | NetAcres, GIS_ACRES | DeedHold, MailName, MailAddr1 | mringler_confluence; vendor/third-party copy; purpose-built subset? check |
| Kossuth | https://services.arcgis.com/4YineAQdtmx0tv46/arcgis/rest/services/Kossuth_Parcels/FeatureServer/0 | 26150 | 2026-11-06 | 3857 | PIN, PIN_NUM | Acreage, GIS_ACRES | TYPEOFOWNERMAILINGADDR, PRIMARYNAME1, PRIMARYNAME2 | pabitra_Magnasoft; vendor/third-party copy |
| Mahaska | https://services7.arcgis.com/zJyxPPclxiaGtLK4/arcgis/rest/services/Parcels/FeatureServer/0 | 22455 | 2024-04-02 | 3857 | PARCELID | Acres, AcreValue | DEEDHOLD, Deedhold2, STREETNAME | Sean_Murphy;  |
| Marion | https://services6.arcgis.com/LBWxjYS96OaeV3BT/arcgis/rest/services/2024_02_20_Review_Existing_MCS_Watersheds_Parks___Trails_WFL1/FeatureServer/13 | 300856 | 2024-02-21 | 3857 | ParcelID, PARCELS | NetAcres, GIS_ACRES | DeedHold, MailName, MailAddr1 | mringler_confluence; vendor/third-party copy; purpose-built subset? check |
| Mills | https://services1.arcgis.com/20XE3PmEegLQbaze/arcgis/rest/services/Parcels/FeatureServer/0 | 17674 | 2022-03-09 | 3857 | PIN, Parcel_ID | Graphic_Ac, GrossAcres | Streetname, DeedHold | pbinns; stale |
| Mitchell | https://services.arcgis.com/4YineAQdtmx0tv46/arcgis/rest/services/Parcel_MitchellIA/FeatureServer/0 | 12182 | 2026-07-20 | 3857 | ParcelNumber, PIN | Acreage | OwnerName2, OwnerAddress1, OwnerName | pabitra_Magnasoft; vendor/third-party copy |
| Monona | https://services9.arcgis.com/iERBXXD4hiy1L6en/arcgis/rest/services/Iowa_Qualified_Parcels/FeatureServer/0 | 7198 | 2026-04-05 | 3857 | PARCELNUMB | CalcAcres | COUNTYNAME, DEEDHOLDER | jcrhodes_civiclens; vendor/third-party copy |
| Muscatine | https://services.arcgis.com/YKu9KTHe0ln1JUmf/arcgis/rest/services/ParcelPricing_gdb/FeatureServer/0 | 24794 | 2022-04-13 | 3857 | PIN | ACRES | MailAddress, MailCity, MailZIP | MAGICAdmin; stale |
| Polk | https://services.arcgis.com/lcU85Lh3UvDs5Naw/arcgis/rest/services/PolkParcelsValues5_28_2026/FeatureServer/0 | 219672 | 2026-05-29 | 3857 | PIN, ParcelId | GrossAcres, NetAcres | StreetName, DataOwner | eklimowski;  |
| Wapello | https://services3.arcgis.com/aLwLS213i9i4uE4V/arcgis/rest/services/AirportGrowthAreaParcels/FeatureServer/3 | 30286 | 2025-12-22 | 3418 | PIN, Parcel | ACREAGE, DEEDEDACRE | DEEDHOLDER, DEEDHOLD_1, DEEDHOLD_2 | eltahira; purpose-built subset? check |
| Warren | https://services.arcgis.com/lcU85Lh3UvDs5Naw/arcgis/rest/services/Parcels051622/FeatureServer/0 | 35498 | 2026-10-09 | 3418 | PARCELID, Parcel_Num | AgNetAcres, GROSSAC | DEEDHOLD, MAILNAME, MAILADDR1 | eklimowski;  |
| Wayne | https://services5.arcgis.com/JzjHkPYdZx3hBL2l/arcgis/rest/services/WayneCoParcelsJan2023_view/FeatureServer/1 | 14002 | 2024-01-11 | 6465 | pin, PARCELPIN | GIS_ACRES, DEEDEDACRE | DEEDHOLDER, MAILTO_ADD, MAILTO_A_1 | CorydonCityHall;  |
| Winneshiek | https://services1.arcgis.com/iTD9H5n0iOsV1oub/arcgis/rest/services/Winn_Parcels/FeatureServer/0 | 21005 | 2024-09-16 | 3857 | PIN, parcelid | grossacres, netacres | streetname, DEEDHOLD | aramseth1;  |

| County, KY | Layer URL | n | edit | SR | parcel no. | acres | owner fields (exclude) | host / flags |
|---|---|---|---|---|---|---|---|---|
| Barren | https://services9.arcgis.com/3EpidazL61WC8HDd/arcgis/rest/services/PARCELS/FeatureServer/0 | 25451 | 2026-10-20 | 2247 | PARCEL_ID | ACREAGE | NAME, SELLERNAME | BITS42141;  |
| Breathitt | https://services.arcgis.com/9Dz5quHPmab2pMtb/arcgis/rest/services/Breathitt_Parcels/FeatureServer/1 | 9842 | 2023-05-26 | 3089 | PARCEL, PARCEL_ID | ACRES | Name_1, Name_2, Mailing_Ad | dougcurl; stale |
| Campbell | https://services.arcgis.com/iTSe7lvRheIWGsxW/arcgis/rest/services/Parcels_03152023_gdb/FeatureServer/0 | 114001 | 2023-03-15 | 3857 | ? | - | owner, MailAdd, MailCty | dhunt_SD1; stale; no acres field |
| Hardin | https://services1.arcgis.com/fYwcHOBzInDTQxh0/arcgis/rest/services/Hardin_Parcels_08_11_22/FeatureServer/0 | 48129 | 2023-02-02 | 3857 | PARCEL_ID, PARCEL | ACRES | NAME, MAIL_ADD | nick.douthitt; stale |
| Henderson | https://services.arcgis.com/Iwwqwcdc5CWG2jt9/arcgis/rest/services/Parcels_svc/FeatureServer/2 | 22930 | 2026-09-01 | 2247 | ? | GIS_ACRES | - | HendersonKY;  |
| Henry | https://services5.arcgis.com/SRuaqVyoD8TEQJga/arcgis/rest/services/HenryCoParcels/FeatureServer/13 | 9449 | 2026-10-02 | 103287 | PARCEL_ID, PARCEL | ACRES, FarmAcres | Name | zher;  |
| Jefferson | https://services1.arcgis.com/79kfd2K6fskCAkyg/arcgis/rest/services/Urban_Parcels/FeatureServer/3 | 175049 | 2024-02-27 | 2246 | PARCELID | ACRES | CUR_NAME2 | LDC.Reform_Metro;  |
| Jessamine | https://services8.arcgis.com/zS6BFcOikVpehjJD/arcgis/rest/services/Parcels_Published/FeatureServer/0 | 22501 | 2026-07-08 | 3857 | PARCEL_ID, PARCEL | ACRES | MAIL_ADD, NAME | (a county staff account);  |
| Kenton | https://kcgis.kentoncountyky.gov:6443/arcgis/rest/services/PVAWebMap2/MapServer/15 | 64645 | - | 2891 | ? | GIS_ACRE, per_acre | OWNER_NAME, Mail_Address | zack.reinersman_kydor;  |
| Logan | https://services8.arcgis.com/7e3keeeTDDSxPouL/arcgis/rest/services/Parcels_Logan081624/FeatureServer/0 | 20424 | 2024-09-05 | 2247 | PARCEL_ID, PARCEL | ACRES | Name, ST_NAME | dennistoland;  |
| Madison | https://arcserver.madisoncountyky.us/arcgis/rest/services/County_Web_Maps/Parcels_2024/MapServer/1 | 40579 | - | 2247 | Parcel_ID, Parcel | Acres | - | MadisonCountyKY;  |
| Meade | https://services5.arcgis.com/9Z9r3rLUCq0SjsRb/arcgis/rest/services/MeadeCountyKY_Parcels_20241230/FeatureServer/0 | 15946 | 2024-12-30 | 3857 | Parcel_ID, PARCEL | ACRES | Name | dave.tenney_evsketchinspect; vendor/third-party copy |
| Montgomery | https://services3.arcgis.com/aaZhjjkUqOHS7oRg/arcgis/rest/services/Montgomery_Parcels_view/FeatureServer/132 | 12737 | 2025-07-21 | 2246 | ? | - | - | geo_sims; no acres field |
| Oldham | https://services5.arcgis.com/4eBIYcSR3sVL9y0D/arcgis/rest/services/Parcels/FeatureServer/0 | 27274 | 2026-10-22 | 3857 | PARCELID | ACRES | - | Matthew.Tolar;  |
| Pendleton | https://maps.linkgis.org/server/rest/services/CC_KC_PCTheme/MapServer/18 | 9023 | - | 2891 | PARCEL_ID, PARCEL | ACRES, FarmAcres | Name | budman;  |
| Pulaski | https://services9.arcgis.com/2rJXfGpU7WMGx1RV/arcgis/rest/services/Parcels_10_2025/FeatureServer/0 | 48038 | 2026-06-02 | 3857 | PARCEL_ID | ACRES | StreetName, Owner1, Owner2 | Pulaski911KY;  |
| Shelby | https://services2.arcgis.com/VqPd1Ybcc46AvijK/arcgis/rest/services/Parcels_Service121324/FeatureServer/0 | 23062 | 2026-02-27 | 3857 | PARCEL_ID | - | Name | triples; no acres field |
| Todd | https://services2.arcgis.com/UAAKLK1ZNmY4DOkd/arcgis/rest/services/Parcels/FeatureServer/6 | 9497 | 2026-06-25 | 2247 | PARCEL, PARCEL_ID | ACRES | NAME | ccmiller22;  |
| Warren | https://services8.arcgis.com/7e3keeeTDDSxPouL/arcgis/rest/services/Parcels/FeatureServer/0 | 61762 | 2026-10-28 | 2247 | ? | ACRES | ST_NAME, ST_NAME_1, SUBNAME | dennistoland;  |
| Woodford | https://services9.arcgis.com/eE18Y8QhAVKzp7mP/arcgis/rest/services/Parcels/FeatureServer/0 | 12570 | 2026-10-14 | 2246 | PARCEL | GISAcres, Acreage | Name, SellerName | kjohns1540;  |

| County, SD | Layer URL | n | edit | SR | parcel no. | acres | owner fields (exclude) | host / flags |
|---|---|---|---|---|---|---|---|---|
| Beadle | https://www.1stdistrict.org/arcgis/rest/services/Beadle/beadleparcels/MapServer/0 | 16909 | - | 4457 | PARCEL_ID | LEGAL_ACRE | TOWNSHIP_NAME, CODE_NAME, OWNER_NAME | GDITAdmin (catalogue only; county server) |
| Brown | https://services5.arcgis.com/H3Xuuu0h4PaTeWwU/arcgis/rest/services/Parcels_2025/FeatureServer/0 | 44183 | 2025-06-05 | 4326 | ? | ACRES | NAME, ZONE_NAME | john.p;  |
| Brule | https://services.arcgis.com/DN2fPfpggEPlLhP6/arcgis/rest/services/Parcels_(Brule_Co)/FeatureServer/0 | 8548 | 2025-01-22 | 3857 | PARCEL_ID | - | - | (a personal ArcGIS account); vendor/third-party copy; no acres field |
| Buffalo | https://services6.arcgis.com/15GJI8WbC3n3DIUU/arcgis/rest/services/Buffalo_County_Parcels_2019/FeatureServer/12 | 2217 | 2026-02-05 | 3857 | ? | - | - | isg.BusinessAnalyst; vendor/third-party copy; no acres field |
| Codington | https://www.1stdistrict.org/arcgis/rest/services/Codington/codingtonparcels/MapServer/10 | 18479 | - | 4457 | ? | acres, LEGAL_ACRE | CODE_NAME, OWNER1, OWNER_STRE | GDITAdmin (catalogue only; county server) |
| Dewey | https://services3.arcgis.com/VaWuldDb7HYFU2ja/ArcGIS/rest/services/DEWEY_COUNTY_LAYERS/FeatureServer/4 | 12523 | 2023-10-25 | 3857 | PARCEL_ID, PARCEL_NUMBER | DEEDED_ACRES | PARTIAL_OWNER, DEEDHOLDER, MAILING_ADDRESS_LINE1 | GDITAdmin (catalogue only; county server); stale |
| Hughes | https://services6.arcgis.com/15GJI8WbC3n3DIUU/arcgis/rest/services/Hughes_County_Parcels_2023/FeatureServer/13 | 12886 | 2026-02-05 | 3857 | PARCEL_ID | ACRES__LOT | OWNER_NAME, OWNER_STRE, OWNER_CITY | isg.BusinessAnalyst; vendor/third-party copy |
| Lawrence | https://services.arcgis.com/F7DSX1DSNSiWmOqh/arcgis/rest/services/Western_SD_Parcels_Under_25_Acres_WFL1/FeatureServer/2 | 9965 | 2026-05-14 | 3857 | ? | - | - | (a personal ArcGIS account); no acres field |
| Lyman | https://services6.arcgis.com/15GJI8WbC3n3DIUU/arcgis/rest/services/Lyman_County_Parcels/FeatureServer/14 | 10788 | 2026-02-05 | 3857 | ? | acres, CAMA_ACRES | CAMA_OWNERNAME, CAMA_SORTNAME, CAMA_ADD_OWNER | isg.BusinessAnalyst; vendor/third-party copy |
| Minnehaha | https://gis.minnehahacounty.gov/minnemap/rest/services/Parcels/MapServer/0 | 23130 | - | 32164 | ? | TOTAL_ACREAGE | - | hjerke;  |
| Stanley | https://services6.arcgis.com/15GJI8WbC3n3DIUU/arcgis/rest/services/Stanley_County_Parcels_2023/FeatureServer/15 | 10801 | 2026-02-05 | 3857 | PARCEL_ID, PARCELID | CAMA_ACRES | CAMA_OWNER, CAMA_MAILI, TAX_OWNER_ | isg.BusinessAnalyst; vendor/third-party copy |
| Yankton | https://services6.arcgis.com/Iz7mflZV1DVFSE2G/arcgis/rest/services/PARCELS/FeatureServer/0 | 15947 | 2025-04-17 | 3455 | PARCEL_ID, Parcel | Acres | Name, mailing, mailing_ci | Harry.Redman_YCOEM;  |


### Illinois notes
- Terms found:
  - DuPage: the county clerk's disclaimer covers warranty only.
  - Kane: "No warranty ... County of Kane".
  - Marion (BHA REACH): accessInformation reads "Copyright BHA, 2025". That is a vendor copyright, so ask BHA or the county before a paid product uses it.
  - Every other layer states no terms.
- Bruce Harris & Associates' own server `ags.bhamaps.com` presents an EXPIRED TLS certificate (SEC_E_CERT_EXPIRED), so it can't be used as is. Its PAT_Taxmap services are catalogued for Christian, Edgar, Ford, Iroquois, Jackson, Lawrence, Macoupin, Massac, Moultrie, Shelby, Vermilion and Williamson. Several of those counties have an ArcGIS Online copy that works (see the table).
- Token required:
  - Kankakee's k3gis.com (its ArcGIS Online `Parcels_and_Subdivisions_AGOL` is open).
  - Carroll (Carrol_County_Base_Data).
  - Perry (PerryILFeatures).
- Gone ("Invalid URL" or "not started"):
  - the old `services.arcgis.com/4YineAQdtmx0tv46/.../<County>ILFeatures` names, now renamed to Parcel_<County>IL and similar;
  - Knox KnoxV1;
  - Logan_Flex_Property;
  - Woodford on centralilmaps.com.
- Not found, or no hit at the point: Alexander, Calhoun, Carroll, Cass, Champaign (only a 2022 Champaign–Urbana subset), Crawford, Gallatin, Hardin, Henderson, Jefferson, Knox, Lee, Livingston, Mason, Massac, Menard, Monroe (its 2019 layer missed the point), Montgomery, Moultrie, Ogle, Perry, Pike, Pope, Pulaski, Richland, Saline, Sangamon, Schuyler, Scott, Stark and Stephenson.
- Left out on purpose, because county_parcels.py already excludes them for their terms: Madison, McHenry, Peoria, Whiteside and Jo Daviess.

### Kansas notes
- DASC (services.kansasgis.org) is the state data centre the app already uses for Comanche and Elk.
  - `arcgis3/rest/services/forka/EagleView_Parcels/MapServer/0` also holds Chautauqua (CQ) and Gray (GY). It has an ACRES field, and the acres also appear in LEGALDESCRIPTION. Verified at each county's point.
  - `arcgis4/rest/services/KS_Parcels_ORKA_EB/FeatureServer/0` holds Cheyenne, Rawlins, Sherman and Thomas, with KSPID only and no acres. Verified for Thomas. Its copyright reads "All Kansas counties, the Kansas Department of Revenue, DASC". The code records DASC ORKA as CC0; that is unverified for this service.
- Several rows are subsets or purpose-built layers. Check them before use:
  - KDHE "JustPriorityareas" (Jackson) and "JustTA" (Marshall);
  - "Exempt_Parcels" (McPherson);
  - "Enviromental_Parcels", one Salina-area layer covering Ellsworth, Lincoln and Saline;
  - "Tax_Unit_Review_2021" (Reno);
  - Johnson (covers only 36% of the county's box).
- Schneider's `wfs.schneidercorp.com` (Cowley) is the vendor's own server. The county's agreement with the vendor is unknown.

### Iowa notes
- Third-party copies; do not use them:
  - "Review_Existing_MCS_Watersheds" (Jasper, Marion, Polk, Warren), from a consultant;
  - civiclens "Iowa_Parcels_Demo_v2" (Harrison, Monona).
- Schneider's `wfs.schneidercorp.com` (Benton) is the vendor's own server.
- Linn and Scott are already left out on purpose.

### Kentucky / South Dakota notes
- Kentucky layers that aren't county parcel layers:
  - Campbell and Kenton: an SD1 sewer district copy from 2023;
  - Nelson and Trimble: tiny subsets.
- South Dakota:
  - isg.BusinessAnalyst (Hughes, Lyman, Stanley, Buffalo) is a consultant.
  - First District (www.1stdistrict.org) also serves Miner (minerparcelswfs) besides Beadle and Codington. Not probed.
