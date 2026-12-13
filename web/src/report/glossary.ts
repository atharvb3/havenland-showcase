/**
 * Plain-language meanings for the technical words on the Site Card and in the report: one
 * sentence or two each, general (true everywhere the term is used), with a link to the
 * publisher's own explanation where there is one.
 */

export type TermId =
  | "flood_zone"
  | "hydrologic_group"
  | "septic_rating"
  | "capacity_factor"
  | "seismic_design_category"
  | "design_acceleration"
  | "wildfire_hazard_potential"
  | "burn_probability"
  | "hardiness_zone"
  | "degree_days"
  | "zoning"
  | "prior_appropriation"
  | "riparian";

export interface Term {
  term: string;
  definition: string;
  /** The publisher's explanation; null where it's local (e.g. each county's zoning code). */
  link: { label: string; url: string } | null;
}

const WEB_SOIL_SURVEY = {
  label: "USDA NRCS Web Soil Survey",
  url: "https://websoilsurvey.nrcs.usda.gov/app/",
};
const USGS_DESIGN = {
  label: "USGS Seismic Design Web Services",
  url: "https://earthquake.usgs.gov/ws/designmaps/",
};

export const GLOSSARY: Record<TermId, Term> = {
  flood_zone: {
    term: "Flood zone",
    definition:
      "FEMA's flood maps label land by flood risk. Zones starting with A or V are the 100-year floodplain (at least a 1% chance of flooding in any year), shaded Zone X is the 500-year floodplain (0.2%), Zone X is outside both, and Zone D means the risk hasn't been studied.",
    link: { label: "FEMA: flood zones", url: "https://www.fema.gov/glossary/flood-zones" },
  },
  hydrologic_group: {
    term: "Hydrologic soil group",
    definition:
      "NRCS sorts soils into groups A to D by how readily water soaks in once they're wet. A (often sandy) soaks it up fastest and sheds the least runoff; D (often clay, or shallow over rock or a high water table) soaks in slowest and sheds the most. A dual group such as A/D behaves like the first letter when drained and the second when not.",
    link: WEB_SOIL_SURVEY,
  },
  septic_rating: {
    term: "NRCS septic rating",
    definition:
      "NRCS rates how well a soil suits a septic drain field: not limited, somewhat limited or very limited, from things like slope, depth to bedrock or a water table, flooding and how fast water moves through it. It's a map-scale rating: a perc test and the county's septic permit decide.",
    link: WEB_SOIL_SURVEY,
  },
  capacity_factor: {
    term: "Capacity factor",
    definition:
      "A solar array's yearly output compared with what it would make running at full rated power every hour of the year. Higher means more usable sun, so more power from the same panels.",
    link: { label: "NREL PVWatts", url: "https://pvwatts.nrel.gov/" },
  },
  seismic_design_category: {
    term: "Seismic design category",
    definition:
      "A building-code rating from A to F for how much earthquake resistance a building must be designed with, set by the expected ground shaking and how the building is used. Higher letters call for more earthquake design.",
    link: USGS_DESIGN,
  },
  design_acceleration: {
    term: "SDS and SD1",
    definition:
      "The design earthquake's shaking that the building code uses, as a fraction of gravity (g): SDS for short, stiff buildings such as most houses, SD1 for taller, more flexible ones.",
    link: USGS_DESIGN,
  },
  wildfire_hazard_potential: {
    term: "Wildfire hazard potential",
    definition:
      "A USDA Forest Service index of how hard a wildfire here would be to contain, from vegetation and fire modeling. It compares places across the US; it isn't the chance of a fire.",
    link: {
      label: "USDA Forest Service Fire Modeling Institute",
      url: "https://www.firelab.org/project/wildfire-hazard-potential",
    },
  },
  burn_probability: {
    term: "Burn probability",
    definition:
      "The modeled chance that wildfire reaches a spot in any one year, from simulating many fire seasons. It says how often, not how severe.",
    link: { label: "Wildfire Risk to Communities", url: "https://wildfirerisk.org/" },
  },
  hardiness_zone: {
    term: "Plant hardiness zone",
    definition:
      "USDA zones are set by the average coldest winter night: each zone spans 10 °F, split into a and b halves of 5 °F. Plant labels list the zones a plant survives.",
    link: { label: "USDA Plant Hardiness Zone Map", url: "https://planthardiness.ars.usda.gov/" },
  },
  degree_days: {
    term: "Degree days",
    definition:
      "Heating degree days add up, over a year, how far each day's average temperature falls below 65 °F; cooling degree days, how far it rises above. More means more heating or cooling.",
    link: {
      label: "National Weather Service",
      url: "https://www.weather.gov/key/climate_heat_cool",
    },
  },
  zoning: {
    term: "Zoning",
    definition:
      "Local rules on what land may be used for and how: minimum lot size, how many dwellings, setbacks, animals and businesses. Each county or town writes its own code, so the same letters mean different things in different places: ask the county planning office.",
    link: null,
  },
  prior_appropriation: {
    term: "Prior appropriation",
    definition:
      "Western water law, “first in time, first in right”: whoever first put water to beneficial use holds the senior right, and junior rights are cut first in a shortage. A water right can be separate from the land, so owning land doesn't by itself give a right to the water.",
    link: {
      label: "Cornell Law School, Legal Information Institute",
      url: "https://www.law.cornell.edu/wex/prior_appropriation_doctrine",
    },
  },
  riparian: {
    term: "Riparian rights",
    definition:
      "Eastern water law: land that touches a river or lake carries a right to make reasonable use of its water, shared with the other landowners along it. Many states also require permits for large withdrawals.",
    link: {
      label: "Cornell Law School, Legal Information Institute",
      url: "https://www.law.cornell.edu/wex/riparian_rights",
    },
  },
};

/** Row labels (the report and compare) and fit check ids, to the term that explains them. */
const BY_LABEL: Record<string, TermId> = {
  "flood zone": "flood_zone",
  flood: "flood_zone",
  "hydrologic group": "hydrologic_group",
  "septic fields (nrcs)": "septic_rating",
  "septic fields": "septic_rating",
  septic: "septic_rating",
  "capacity factor": "capacity_factor",
  sun: "capacity_factor",
  "seismic design category": "seismic_design_category",
  "earthquake design": "seismic_design_category",
  "design accelerations": "design_acceleration",
  "wildfire, chance a year": "burn_probability",
  wildfire: "burn_probability",
  "hardiness zone": "hardiness_zone",
  "degree days": "degree_days",
  zoning: "zoning",
};

/** The glossary term for a row label or a fit check id, if there is one. */
export function termFor(labelOrId: string): TermId | null {
  return BY_LABEL[labelOrId.trim().toLowerCase()] ?? null;
}
