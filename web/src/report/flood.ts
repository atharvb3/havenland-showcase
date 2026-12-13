/** What FEMA's zone codes mean (fixed definitions from FEMA's flood map legend). */
export function floodMeaning(zone: string, subtype: string | null, sfha: boolean | null): string {
  if (sfha || /^(A|V)/.test(zone)) {
    return `In the 100-year floodplain (1% chance of flooding a year)${zone.startsWith("V") ? " with wave action" : ""}: federally backed mortgages require flood insurance.`;
  }
  if (zone === "X" && subtype && /0\.2/.test(subtype)) {
    return "In the 500-year floodplain (0.2% chance a year): moderate risk, insurance optional.";
  }
  if (zone === "X") return "Outside the 100- and 500-year floodplains: minimal mapped risk.";
  if (zone === "D") return "Flood risk not studied here.";
  return subtype ?? "";
}

/** A short form for tables: "Zone X: minimal mapped risk". */
export function floodShort(zone: string, subtype: string | null, sfha: boolean | null): string {
  if (sfha || /^(A|V)/.test(zone)) return `Zone ${zone}: 100-year floodplain`;
  if (zone === "X" && subtype && /0\.2/.test(subtype)) return `Zone ${zone}: 500-year floodplain`;
  if (zone === "X") return `Zone ${zone}: minimal mapped risk`;
  if (zone === "D") return `Zone ${zone}: risk not studied`;
  return `Zone ${zone}`;
}
