import type { Staples } from "../api/types";

/**
 * What a household's staples come to in a year, and what it takes to raise them: hens for the
 * eggs, animals for the meat, goats for the milk, bushels (and, where the soil survey gives a
 * yield, acres) of wheat for the flour. Amounts per person are USDA ERS availability; the yields
 * are the published figures api/app/staples.py serves, each with its source. A figure with no
 * source stays unknown.
 */
export interface StapleLine {
  food: string;
  /** For the household, a year (null: ERS had no value). */
  amount: number | null;
  unit: string;
  year: number | null;
  /** What raises it, in words; null when there's no published yield to say it with. */
  supply: string | null;
}

const yieldOf = (s: Staples, key: string) => s.yields.find((y) => y.key === key)?.amount ?? null;

function count(n: number, one: string, many = `${one}s`) {
  const r = n < 10 ? Math.round(n * 10) / 10 : Math.round(n);
  return `${r} ${r === 1 ? one : many}`;
}

export function staplesFor(s: Staples, people: number, wheatBuPerAcre: number | null): StapleLine[] {
  return s.per_person.map((p) => {
    const amount = p.amount == null ? null : p.amount * people;
    let supply: string | null = null;
    if (amount != null && amount > 0) {
      if (p.food === "Eggs") {
        const per = yieldOf(s, "eggs_per_hen");
        if (per) supply = `${count(amount / per, "laying hen")} at ${per} eggs a hen a year`;
      } else if (p.food === "Beef") {
        const per = yieldOf(s, "beef_per_steer");
        if (per) supply = `${count(amount / per, "head of cattle", "head of cattle")} at ${per} lb carcass each`;
      } else if (p.food === "Pork") {
        const per = yieldOf(s, "pork_per_hog");
        if (per) supply = `${count(amount / per, "hog")} at ${per} lb carcass each`;
      } else if (p.food === "Lamb and mutton") {
        const per = yieldOf(s, "lamb_per_sheep");
        if (per) supply = `${count(amount / per, "lamb")} at ${per} lb carcass each`;
      } else if (p.food === "Milk to drink") {
        const nubian = yieldOf(s, "milk_nubian");
        const dwarf = yieldOf(s, "milk_nigerian_dwarf");
        if (nubian && dwarf)
          supply = `${count(amount / nubian, "Nubian doe")} in milk (${nubian} lb a lactation), or ${count(amount / dwarf, "Nigerian Dwarf doe")} (${dwarf} lb)`;
      } else if (p.food === "Wheat flour") {
        const bu = yieldOf(s, "wheat_bu_per_100lb_flour");
        if (bu) {
          const bushels = (amount / 100) * bu;
          supply = `${count(bushels, "bushel")} of wheat`;
          supply += wheatBuPerAcre
            ? `: about ${(bushels / wheatBuPerAcre).toFixed(2)} acres at the soil survey's ${wheatBuPerAcre} bushels an acre`
            : "; acres unknown (the soil survey gives no wheat yield here)";
        }
      } else if (p.food === "Chicken") {
        const per = yieldOf(s, "chicken_per_bird");
        if (per) supply = `${count(amount / per, "broiler")} at ${per} lb ready-to-cook each`;
      }
    }
    return { food: p.food, amount, unit: p.unit, year: p.year, supply };
  });
} // prettier-ignore
