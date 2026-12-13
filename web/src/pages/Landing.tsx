import { useEffect, useRef, useState, type ReactNode } from "react";
import { ThemeToggle } from "../components/ThemeToggle";

/**
 * The public front door (route /). Every image is a render from the app itself, and every
 * number quoted is real data for a real site, labelled with where and when it was retrieved.
 */

const APP = "/app";

/** Fade content up as it scrolls into view (respects reduced-motion). */
function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const items = root.querySelectorAll<HTMLElement>("[data-reveal]");
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      items.forEach((el) => el.classList.add("is-in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            io.unobserve(e.target);
          }
        }),
      { rootMargin: "0px 0px -10% 0px" },
    );
    items.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return ref;
}

const SOURCES = [
  "USGS 3DEP",
  "USGS NAIP",
  "USGS Water Data",
  "USDA NRCS SSURGO",
  "NREL PVWatts",
  "FEMA NFHL",
  "USDA Forest Service",
  "Open-Meteo ERA5",
  "OpenStreetMap",
  "Meta & WRI canopy heights",
  "AWS Terrain Tiles",
];

// Real values for the Granite Dells test site (34.5905, -112.4235), retrieved 2026-10-25.
const EXAMPLE: [string, string, string][] = [
  ["Elevation", "1,592 m", "USGS 3DEP"],
  ["Slope", "4.4° mean · 89% under 8°", "Copernicus DEM via Open-Meteo"],
  ["Soil", "Barkerville, well drained", "USDA NRCS SSURGO"],
  ["Solar, 10 kW", "18,066 kWh a year", "NREL PVWatts v8"],
  ["Rain", "318 mm a year (2016–2025)", "Open-Meteo ERA5"],
  ["Groundwater", "53 ft down, 0.8 km away (1982)", "USGS Water Data"],
  ["Flood", "Zone X, minimal risk", "FEMA NFHL"],
  ["Wildfire", "0.24% chance a year", "USDA Forest Service"],
];

export function Landing() {
  const ref = useReveal();
  useEffect(() => {
    document.title = "Havenland · Know the land, then build on it";
  }, []);
  return (
    <div ref={ref} className="landing bg-tint text-ink">
      <Nav />
      <Hero />
      <Sources />
      <Buyers />

      <Chapter
        n="01"
        kicker="What is here"
        title="Every fact about a piece of land, on one card."
        body="Click any point in the United States. Havenland pulls elevation, slope, soils, solar yield, ten years of climate, groundwater, flood zones and wildfire likelihood from the agencies that measure them. Each number shows its source and the date it was retrieved. When a source has no answer, the card says unknown. It never guesses."
        image="/landing/site-card.jpg"
        alt="The Site Card for a site near Prescott, Arizona, with terrain, soil, sun, climate, groundwater and hazards"
        aside={<ExampleCard />}
      />

      <Chapter
        n="02"
        kicker="Outline it"
        title="Draw the parcel. Read the map around it."
        body="Click the corners of the land, or import a GeoJSON or KML outline, and see its acreage at once. Tilt the satellite map over true-scale terrain, shade the relief, and lay FEMA flood zones or the Forest Service's wildfire likelihood over it, each with the publisher's own legend."
        image="/landing/map.jpg"
        alt="A drawn 19.6-acre parcel beside Watson Lake, Arizona, on the satellite map tilted over 3D terrain"
        flip
      />

      <Chapter
        n="03"
        kicker="What could it become"
        title="The real land in 3D, out to the horizon."
        body="USGS lidar terrain draped with 30 cm aerial photos, rings of land reaching twenty-four kilometres to a curved horizon, and the parcel's actual trees at their measured heights. Your boundary stands on the ground. Put down homes, cabins, greenhouses, tanks and solar rows at true size, then play the sun across the longest and shortest days of the year."
        image="/landing/homestead.jpg"
        alt="A house, cabin, greenhouse, water tank and solar row placed on real terrain and aerial imagery in Arizona"
      />

      <Chapter
        n="04"
        kicker="Design it, then walk in"
        title="Describe a building. Edit the blueprint. Step inside."
        body="Every building is an editable plan. Describe one in plain words and a local AI model drafts it. Then drag walls in the blueprint, add doors and windows, and pick materials. The rooms furnish themselves. Walk through at eye height, with daylight coming in through the windows you placed."
        image="/landing/interior.jpg"
        alt="Standing in the living room of a designed house, looking past the sofa and window into the kitchen"
        flip
      />

      <Chapter
        n="05"
        kicker="Does it work"
        title="Water, power and fit, from that site's own numbers."
        body="Rain off your roofs against what your household drinks. Placed solar against what your homes use. Tank storage in days. Then pass, watch or fail checks for a home, growing food, solar or a small community, each one naming its number, its rule and its source. Nothing is blended into a score you can't read."
        image="/landing/systems.jpg"
        alt="The systems panel: roof rainwater against household need, tank storage, and solar against home use"
      />

      <Tools />

      <ReportBand />
      <Principles />
      <Closing />
      <Footer />
    </div>
  );
}

function Nav() {
  return (
    <nav className="absolute inset-x-0 top-0 z-20">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-5 text-white">
        <a href="/" className="font-serif text-2xl tracking-tight">
          Havenland
        </a>
        <div className="hidden items-center gap-8 text-sm text-white/85 md:flex">
          <a href="#buyers" className="hover:text-white">
            Buying land
          </a>
          <a href="#chapters" className="hover:text-white">
            How it works
          </a>
          <a href="#principles" className="hover:text-white">
            Principles
          </a>
          <a href="#sources" className="hover:text-white">
            Data
          </a>
          <a href="/listings" className="hover:text-white">
            Listings
          </a>
          <a href="/directory" className="hover:text-white">
            Directory
          </a>
          <ThemeToggle />
          <a
            href={APP}
            className="rounded-full bg-white px-4 py-1.5 font-medium text-[#1b2a23] transition hover:bg-[#e8efe9]"
          >
            Open Havenland
          </a>
        </div>
        <div className="flex items-center gap-2 md:hidden">
          <ThemeToggle />
          <a href={APP} className="rounded-full bg-white px-4 py-1.5 text-sm text-[#1b2a23]">
            Open
          </a>
        </div>
      </div>
    </nav>
  );
}

function Hero() {
  return (
    <header className="relative isolate flex min-h-[92vh] items-end overflow-hidden">
      <img
        src="/landing/hero.jpg"
        alt="Granite Dells, Arizona, rendered from USGS terrain and aerial photos out to the horizon"
        className="landing-hero-img absolute inset-0 -z-20 h-full w-full object-cover"
      />
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-[#0f1a15]/90 via-[#0f1a15]/30 to-[#0f1a15]/40" />
      <div className="mx-auto w-full max-w-7xl px-6 pt-40 pb-20 text-white">
        <p className="landing-in font-mono text-xs tracking-[0.3em] text-[#cfe3d6] uppercase">
          Land intelligence · design · free and open data
        </p>
        <h1 className="landing-in mt-5 max-w-4xl font-serif text-5xl leading-[1.02] font-light tracking-tight [animation-delay:120ms] sm:text-7xl md:text-8xl">
          Know the land.
          <br />
          <span className="italic">Then build on it.</span>
        </h1>
        <p className="landing-in mt-7 max-w-2xl text-lg leading-relaxed text-white/85 [animation-delay:240ms] md:text-xl">
          Havenland shows you a real piece of land: what it's like, how it fits what you want, and
          what you'd build there. It shows it in 3D, with buildings you can design and walk through,
          and with every number traced to its source.
        </p>
        <p className="landing-in mt-4 max-w-2xl text-base leading-relaxed text-[#cfe3d6] [animation-delay:300ms] md:text-lg">
          Buying land? Paste a listing address: see the county parcel, soils, flood, water and a
          buyer's checklist before you call the realtor.
        </p>
        <div className="landing-in mt-9 flex flex-wrap items-center gap-4 [animation-delay:360ms]">
          <a
            href={APP}
            className="rounded-full bg-[#e9f3ec] px-7 py-3 font-medium text-[#1b2a23] shadow-lg shadow-black/20 transition hover:-translate-y-0.5 hover:bg-white"
          >
            Open Havenland →
          </a>
          <a
            href="#buyers"
            className="rounded-full border border-white/40 px-7 py-3 text-white/90 transition hover:border-white hover:text-white"
          >
            Check a listing
          </a>
        </div>
        <p className="landing-in mt-14 text-xs text-white/55 [animation-delay:480ms]">
          Above: Granite Dells, Arizona, from USGS lidar and aerial photos, rendered in Havenland.
        </p>
      </div>
    </header>
  );
}

function Sources() {
  return (
    <section id="sources" className="border-b border-rule bg-tint">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-8 gap-y-3 px-6 py-6">
        <span className="font-mono text-[11px] tracking-[0.25em] text-brass uppercase">
          Built on
        </span>
        {SOURCES.map((s) => (
          <span key={s} className="text-sm text-muted">
            {s}
          </span>
        ))}
      </div>
    </section>
  );
}

// PARCEL_COVERAGE_START
// Where parcel lookup works (GET /api/parcels/coverage), as of 2026-10-27; the live list
// replaces it when the API answers.
type Coverage = { covers: string; country?: string };
const PARCEL_COVERAGE: Coverage[] = [
  { covers: "Yavapai County, AZ" },
  { covers: "Montana" },
  { covers: "Arkansas" },
  { covers: "Colorado (counties that share)" },
  { covers: "North Carolina" },
  { covers: "Vermont" },
  { covers: "Utah" },
  { covers: "Washington" },
  { covers: "Indiana (2022 compilation)" },
  { covers: "Wisconsin" },
  { covers: "Idaho (13 participating counties)" },
  { covers: "Tennessee (86 of 95 counties)" },
  { covers: "New York (counties that share)" },
  { covers: "Virginia" },
  { covers: "Delaware" },
  { covers: "Maryland" },
  { covers: "New Jersey" },
  { covers: "West Virginia" },
  { covers: "Massachusetts" },
  { covers: "Connecticut" },
  { covers: "Maine (organized towns that share)" },
  { covers: "Maine (Unorganized Territory)" },
  { covers: "New Hampshire" },
  { covers: "Nebraska" },
  { covers: "Florida" },
  { covers: "Hawaii" },
  { covers: "Minnesota (counties that opt in)" },
  { covers: "Mississippi (western counties)" },
  { covers: "Mississippi (eastern counties)" },
  { covers: "North Dakota" },
  { covers: "Ohio" },
  { covers: "Wyoming" },
  { covers: "Texas (appraisal districts in StratMap)" },
  { covers: "Mohave County, AZ" },
  { covers: "Cochise County, AZ" },
  { covers: "Navajo County, AZ" },
  { covers: "Coconino County, AZ" },
  { covers: "Apache County, AZ" },
  { covers: "Nevada County, CA" },
  { covers: "Humboldt County, CA" },
  { covers: "Mendocino County, CA" },
  { covers: "Siskiyou County, CA" },
  { covers: "Placer County, CA" },
  { covers: "El Dorado County, CA" },
  { covers: "Shasta County, CA" },
  { covers: "Josephine County, OR" },
  { covers: "Klamath County, OR" },
  { covers: "Kenai Peninsula Borough, AK" },
  { covers: "Fairbanks North Star Borough, AK" },
  { covers: "Valencia County, NM" },
  { covers: "Luna County, NM" },
  { covers: "Washoe County, NV" },
  { covers: "Pennington County, SD" },
  { covers: "Marquette County, MI" },
  { covers: "Bradford County, PA" },
  { covers: "Union County, GA" },
  { covers: "Atkinson County, GA" },
  { covers: "Beckham County, OK" },
  { covers: "France", country: "FR" },
  { covers: "Netherlands", country: "NL" },
  { covers: "Poland", country: "PL" },
  { covers: "Spain", country: "ES" },
  { covers: "Czechia", country: "CZ" },
  { covers: "North Rhine-Westphalia, Germany", country: "DE" },
  { covers: "Brandenburg, Germany", country: "DE" },
  { covers: "Hesse, Germany", country: "DE" },
  { covers: "Berlin, Germany", country: "DE" },
  { covers: "Estonia", country: "EE" },
  { covers: "Portugal (where the cadastro predial is complete)", country: "PT" },
  { covers: "Flanders, Belgium", country: "BE" },
  { covers: "Norway", country: "NO" },
  { covers: "Switzerland", country: "CH" },
  { covers: "New Zealand", country: "NZ" },
  { covers: "Queensland, Australia", country: "AU" },
  { covers: "New South Wales, Australia", country: "AU" },
  { covers: "Australian Capital Territory", country: "AU" },
  { covers: "Victoria, Australia", country: "AU" },
  { covers: "British Columbia, Canada", country: "CA" },
];
// PARCEL_COVERAGE_END
const LOCAL = / (County|Borough), /;

const BUYER_STEPS: [string, string][] = [
  [
    "Paste the listing's address",
    "The pin goes to the county's own address point where one is published. When the search only finds the road or the town, it says so: approximate, not this exact address.",
  ],
  [
    "Pull the county parcel",
    "The outline the county maps, its parcel number, the assessor's acreage and, where the county gives it, the zoning. Owner names are never kept.",
  ],
  [
    "Add the asking price",
    "Price per listed acre and per mapped acre, and whether the listing's acres match the assessor's roll.",
  ],
  [
    "Read the buyer's summary",
    "Septic soils, flood zone, depth to water, road access and wildfire, each with what to ask next. Print it as a land report, or compare listings side by side.",
  ],
];

// Real checks for a 4.27-acre parcel near Williamson, Arizona (Yavapai County parcel; NRCS,
// USGS and USDA Forest Service data), retrieved 2026-10-26.
const SUMMARY_EXAMPLE: [string, string, string, string][] = [
  [
    "Act on",
    "Soil for a septic field",
    "100% of the parcel very limited (NRCS)",
    "Ask the seller for a perc test or an existing septic permit, and budget for an engineered system.",
  ],
  [
    "Check",
    "Depth to groundwater",
    "225 ft at a well 0.35 mi away (2007)",
    "Ask for an existing well log, or nearby wells' logs from the state's well database.",
  ],
  [
    "Check",
    "Wildfire likelihood",
    "0.42% chance a year",
    "Get an insurance quote and plan defensible space around buildings.",
  ],
];

function Buyers() {
  const [coverage, setCoverage] = useState<Coverage[]>(PARCEL_COVERAGE);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/parcels/coverage")
      .then((r) => (r.ok ? (r.json() as Promise<Coverage[]>) : null))
      .then((rows) => !cancelled && rows?.length && setCoverage(rows))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return (
    <section id="buyers" className="border-b border-rule">
      <div className="mx-auto grid max-w-7xl items-start gap-12 px-6 py-24 md:grid-cols-12 md:py-32">
        <div data-reveal className="md:col-span-6">
          <span className="font-mono text-[11px] tracking-[0.25em] text-brass uppercase">
            For land buyers
          </span>
          <h2 className="mt-5 font-serif text-4xl leading-[1.08] font-light tracking-tight md:text-5xl">
            Check the land <span className="italic">before</span> you call the realtor.
          </h2>
          <ol className="mt-10 space-y-7">
            {BUYER_STEPS.map(([t, b], i) => (
              <li key={t} className="grid grid-cols-[2.5rem_1fr] gap-3">
                <span className="font-serif text-3xl leading-none text-muted">{i + 1}</span>
                <div>
                  <h3 className="font-serif text-xl">{t}</h3>
                  <p className="mt-1.5 leading-relaxed text-muted">{b}</p>
                </div>
              </li>
            ))}
          </ol>
          <a
            href={APP}
            className="mt-10 inline-block rounded-full bg-contour px-7 py-3 font-medium text-white shadow-md transition hover:-translate-y-0.5 hover:bg-[#255a4a]"
          >
            Paste a listing address →
          </a>
        </div>
        <div data-reveal className="md:col-span-6 md:col-start-7">
          <figure className="rounded-[18px] border border-rule bg-sheet p-6 shadow-[0_30px_80px_-40px_rgba(27,42,35,0.45)]">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-mono text-[11px] tracking-[0.2em] text-muted uppercase">
                Buyer's summary
              </span>
              <span className="text-xs text-muted">1 to act on · 2 to check</span>
            </div>
            <ol className="mt-4 space-y-4">
              {SUMMARY_EXAMPLE.map(([tag, label, value, next]) => (
                <li key={label} className="grid grid-cols-[3.75rem_1fr] gap-3 text-sm leading-snug">
                  <span
                    className={`self-start rounded px-1 py-0.5 text-center text-[11px] font-medium tracking-wide uppercase ${
                      tag === "Act on" ? "bg-bad-soft text-bad" : "bg-warn-soft text-warn"
                    }`}
                  >
                    {tag}
                  </span>
                  <div>
                    <span className="font-medium">{label}</span>
                    <span className="text-muted">: {value}</span>
                    <p className="mt-0.5">
                      <span className="text-contour">→</span> {next}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
            <figcaption className="mt-5 border-t border-rule pt-3 text-[11px] leading-snug text-muted">
              A real 4.27-acre parcel near Williamson, Arizona: Yavapai County parcel, NRCS soils,
              USGS wells and USDA Forest Service wildfire data, retrieved 2026-10-26.
            </figcaption>
          </figure>
          <div className="mt-8 rounded-xl border border-rule bg-tint px-5 py-4">
            <div className="font-mono text-[11px] tracking-[0.2em] text-brass uppercase">
              Parcel lookup works in
            </div>
            <p className="mt-2 text-sm leading-relaxed">
              <span className="font-medium">US states:</span>{" "}
              {coverage
                .filter((c) => (c.country ?? "US") === "US" && !LOCAL.test(c.covers))
                .map((c) => c.covers)
                .join(" · ")}
            </p>
            <p className="mt-2 text-sm leading-relaxed">
              <span className="font-medium">US counties:</span>{" "}
              {coverage
                .filter((c) => (c.country ?? "US") === "US" && LOCAL.test(c.covers))
                .map((c) => c.covers.replace(/ (County|Borough),/, ","))
                .join(" · ")}
            </p>
            <p className="mt-2 text-sm leading-relaxed">
              <span className="font-medium">Abroad, from national and state cadastres:</span>{" "}
              {coverage
                .filter((c) => (c.country ?? "US") !== "US")
                .map((c) => c.covers)
                .join(" · ")}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              The rest of the Site Card (soils, flood, water, climate, hazards) covers the whole
              United States. Abroad, the parcel, terrain, sun and climate work; the US-only sources
              say "unknown". Elsewhere, draw the boundary or import the county's file.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function Chapter({
  n,
  kicker,
  title,
  body,
  image,
  alt,
  flip,
  aside,
}: {
  n: string;
  kicker: string;
  title: string;
  body: string;
  image: string;
  alt: string;
  flip?: boolean;
  aside?: ReactNode;
}) {
  return (
    <section id={n === "01" ? "chapters" : undefined} className="border-b border-rule">
      <div
        className={`mx-auto grid max-w-7xl items-center gap-12 px-6 py-24 md:grid-cols-12 md:py-32 ${flip ? "" : ""}`}
      >
        <div data-reveal className={`md:col-span-5 ${flip ? "md:order-2 md:col-start-8" : ""}`}>
          <div className="flex items-baseline gap-4">
            <span className="font-serif text-5xl text-muted">{n}</span>
            <span className="font-mono text-[11px] tracking-[0.25em] text-brass uppercase">
              {kicker}
            </span>
          </div>
          <h2 className="mt-5 font-serif text-4xl leading-[1.08] font-light tracking-tight md:text-5xl">
            {title}
          </h2>
          <p className="mt-6 text-lg leading-relaxed text-muted">{body}</p>
          {aside}
        </div>
        <figure
          data-reveal
          className={`md:col-span-7 ${flip ? "md:order-1 md:col-start-1" : "md:col-start-6"}`}
        >
          <div className="overflow-hidden rounded-[18px] bg-[#e4dfd3] shadow-[0_30px_80px_-30px_rgba(27,42,35,0.45)] ring-1 ring-black/5">
            <img src={image} alt={alt} loading="lazy" className="block w-full" />
          </div>
        </figure>
      </div>
    </section>
  );
}

function ExampleCard() {
  return (
    <div className="mt-8 rounded-xl border border-rule bg-sheet p-5 shadow-sm">
      <div className="flex items-baseline justify-between">
        <span className="font-serif text-lg">Granite Dells, Arizona</span>
        <span className="font-mono text-[11px] text-muted">retrieved 2026-10-25</span>
      </div>
      <dl className="mt-3 divide-y divide-[#ebe6da] text-sm">
        {EXAMPLE.map(([k, v, s]) => (
          <div key={k} className="grid grid-cols-[6.5rem_1fr] gap-2 py-1.5">
            <dt className="text-muted">{k}</dt>
            <dd>
              {v}
              <span className="block text-[11px] text-muted">{s}</span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

const TOOLS: { title: string; body: string; image: string; alt: string }[] = [
  {
    title: "Sun path",
    body: "The sun's real track over your building on the solstices and the equinox, hour by hour, with the sun where it is now.",
    image: "/landing/tool-sunpath.jpg",
    alt: "Sun-path arcs for June, March and December over a house on real land",
  },
  {
    title: "Slope map",
    body: "Every few metres of the parcel classed gentle to very steep, and how many acres are under 15° to build on.",
    image: "/landing/tool-slope.jpg",
    alt: "A parcel tinted by slope class, with its breakdown: 82% gentle, 16% moderate, 3% steep",
  },
  {
    title: "Elevation profile",
    body: "Draw a driveway or road and see its climb, its descent and its steepest 20 m before anyone grades it.",
    image: "/landing/tool-profile.jpg",
    alt: "An elevation profile across a parcel, with length, climb and steepest grade",
  },
  {
    title: "Climate ahead",
    body: "The watershed's hot days, frost nights and rain in the 2010s, 2050s and 2080s, from the National Climate Assessment's models.",
    image: "/landing/tool-future.jpg",
    alt: "A table of projected hot days, frost nights and precipitation by decade",
  },
  {
    title: "Growing season",
    body: "Frost dates and the USDA hardiness zone from the nearest NOAA station's 30-year record, with its distance and height.",
    image: "/landing/tool-growing.jpg",
    alt: "Frost-free days, frost dates and hardiness zone from a NOAA station",
  },
];

function Tools() {
  return (
    <section className="border-b border-rule bg-tint">
      <div className="mx-auto max-w-7xl px-6 py-24 md:py-32">
        <div data-reveal className="max-w-3xl">
          <span className="font-mono text-[11px] tracking-[0.25em] text-brass uppercase">
            In the box
          </span>
          <h2 className="mt-5 font-serif text-4xl leading-[1.08] font-light tracking-tight md:text-5xl">
            The questions you'd ask on a site visit, answered before you drive out.
          </h2>
        </div>
        <div className="mt-14 grid gap-8 sm:grid-cols-2 lg:grid-cols-3">
          {TOOLS.map((t, i) => (
            <figure
              key={t.title}
              data-reveal
              style={{ transitionDelay: `${(i % 3) * 80}ms` }}
              className="group overflow-hidden rounded-2xl bg-sheet shadow-[0_20px_50px_-30px_rgba(27,42,35,0.45)] ring-1 ring-black/5"
            >
              <div className="overflow-hidden">
                <img
                  src={t.image}
                  alt={t.alt}
                  loading="lazy"
                  className="block aspect-[8/5] w-full object-cover transition duration-700 group-hover:scale-[1.03]"
                />
              </div>
              <figcaption className="p-5">
                <div className="font-serif text-xl">{t.title}</div>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{t.body}</p>
              </figcaption>
            </figure>
          ))}
          <figure
            data-reveal
            style={{ transitionDelay: "160ms" }}
            className="flex flex-col justify-between rounded-2xl bg-[#1b2a23] p-6 text-[#eef1eb]"
          >
            <div>
              <div className="font-serif text-xl">And take it with you</div>
              <p className="mt-2 text-sm leading-relaxed text-[#c5d1c9]">
                Export your buildings, rooms and furniture as a 3D model (glTF) for Blender or
                SketchUp, print a land report, or compare saved sites side by side.
              </p>
            </div>
            <a
              href="/app"
              className="mt-6 inline-block self-start rounded-full bg-[#e9f3ec] px-5 py-2 text-sm font-medium text-[#1b2a23] transition hover:bg-white"
            >
              Open Havenland →
            </a>
          </figure>
        </div>
      </div>
    </section>
  );
}

function ReportBand() {
  return (
    <section className="bg-[#1b2a23] text-[#eef1eb]">
      <div className="mx-auto grid max-w-7xl items-center gap-12 px-6 py-24 md:grid-cols-2 md:py-32">
        <div data-reveal>
          <span className="font-mono text-[11px] tracking-[0.25em] text-[#d8b878] uppercase">
            Take it with you
          </span>
          <h2 className="mt-5 font-serif text-4xl leading-[1.08] font-light tracking-tight md:text-5xl">
            A land report you can print. Sites you can compare.
          </h2>
          <p className="mt-6 text-lg leading-relaxed text-[#c5d1c9]">
            One page per site: the aerial photo, how it fits, every number with its source, your
            plan's water and power, and the list of things only a site visit can settle. It prints
            or saves as a PDF from the browser. Put saved sites side by side to see where they
            differ.
          </p>
        </div>
        <figure data-reveal className="relative">
          <img
            src="/landing/report.jpg"
            alt="The first page of a printable Havenland land report"
            loading="lazy"
            className="w-full rotate-[-1.5deg] rounded-md shadow-[0_40px_90px_-30px_rgba(0,0,0,0.7)]"
          />
        </figure>
      </div>
    </section>
  );
}

const PRINCIPLES: [string, string][] = [
  [
    "Never invent data",
    "Every number comes from a named source with a retrieval date. Missing means unknown, never a guess. A local model writes the site brief, and every number in it is checked against the data.",
  ],
  [
    "Free first",
    "Public data from USGS, USDA, NREL, FEMA, Open-Meteo and OpenStreetMap; open-source rendering; local AI through Ollama. Paid services such as Google 3D Tiles are optional and capped.",
  ],
  [
    "Rules you can read",
    "Fit checks state their thresholds as rules of thumb. Systems sizing lists every assumption, why it's set where it is, and lets you change it.",
  ],
  [
    "Yours, on your machine",
    "No accounts. Sites, layouts and designs are stored locally, and the AI runs on your own computer.",
  ],
];

function Principles() {
  return (
    <section id="principles" className="border-b border-rule">
      <div className="mx-auto max-w-7xl px-6 py-24 md:py-32">
        <h2
          data-reveal
          className="max-w-3xl font-serif text-4xl leading-[1.08] font-light tracking-tight md:text-5xl"
        >
          Made to be trusted with a decision as big as land.
        </h2>
        <div className="mt-14 grid gap-x-12 gap-y-10 md:grid-cols-2">
          {PRINCIPLES.map(([t, b], i) => (
            <div
              key={t}
              data-reveal
              style={{ transitionDelay: `${i * 80}ms` }}
              className="border-t border-ink/80 pt-5"
            >
              <h3 className="font-serif text-2xl">{t}</h3>
              <p className="mt-3 leading-relaxed text-muted">{b}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="relative isolate overflow-hidden">
      <img
        src="/landing/aerial.jpg"
        alt="Hills and lakes around Prescott, Arizona, rendered from USGS data"
        loading="lazy"
        className="absolute inset-0 -z-20 h-full w-full object-cover"
      />
      <div className="absolute inset-0 -z-10 bg-[#0f1a15]/60" />
      <div className="mx-auto max-w-4xl px-6 py-32 text-center text-white md:py-44">
        <h2 data-reveal className="font-serif text-4xl font-light tracking-tight md:text-6xl">
          Pick a point. See what it is.
          <br />
          <span className="italic">Then make it yours.</span>
        </h2>
        <a
          data-reveal
          href={APP}
          className="mt-10 inline-block rounded-full bg-[#e9f3ec] px-8 py-3.5 font-medium text-[#1b2a23] shadow-lg shadow-black/30 transition hover:-translate-y-0.5 hover:bg-white"
        >
          Open Havenland →
        </a>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="bg-tint">
      <div className="mx-auto flex max-w-7xl flex-col gap-4 px-6 py-10 text-sm text-muted md:flex-row md:items-center md:justify-between">
        <span className="font-serif text-lg text-ink">Havenland</span>
        <span>
          A prototype. Data © its publishers; see the credits in each Site Card and report. Not a
          survey, appraisal or engineering report.
        </span>
      </div>
    </footer>
  );
}
