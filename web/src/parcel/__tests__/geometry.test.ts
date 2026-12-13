import { describe, expect, it } from "vitest";
import {
  areaM2,
  contains,
  formatArea,
  formatLength,
  perimeterM,
  ringFromFile,
  selfIntersects,
  toLandFrame,
  type LonLat,
} from "../geometry";

// The API test's 1 km square at 34.6 N (tests/test_parcel.py::square), with the API's answers.
const SQUARE: LonLat[] = [
  [-112.40546276654818, 34.59550339818138],
  [-112.39453723345183, 34.59550339818138],
  [-112.39453723345183, 34.604496601818624],
  [-112.40546276654818, 34.604496601818624],
];

describe("parcel geometry", () => {
  it("matches the API's area and perimeter", () => {
    expect(areaM2(SQUARE)).toBeCloseTo(999999.998973771, 3);
    expect(perimeterM(SQUARE)).toBeCloseTo(3999.999992861906, 4);
    expect(areaM2([...SQUARE].reverse())).toBeCloseTo(areaM2(SQUARE), 6);
    // An open path (still drawing) leaves out the closing edge.
    expect(perimeterM(SQUARE, false)).toBeCloseTo(3000, 0);
  });

  it("finds crossings but accepts concave lots", () => {
    const bow: LonLat[] = [
      [0, 0],
      [0.001, 0.001],
      [0.001, 0],
      [0, 0.001],
    ];
    expect(selfIntersects(bow)).toBe(true);
    const ell = [
      [0, 0],
      [2, 0],
      [2, 1],
      [1, 1],
      [1, 2],
      [0, 2],
    ].map(([x, y]) => [x * 1e-3, y * 1e-3] as LonLat);
    expect(selfIntersects(ell)).toBe(false);
    // Touching at a shared corner (a pinched figure-eight), and doubling back along an edge.
    const pinched: LonLat[] = [
      [-112, 34],
      [-111.999, 34.001],
      [-111.998, 34.002],
      [-111.998, 34],
      [-111.999, 34.001],
      [-112, 34.002],
    ];
    expect(selfIntersects(pinched)).toBe(true);
    expect(
      selfIntersects([
        [0, 0],
        [0.002, 0],
        [0.002, 0.002],
        [0.001, 0.002],
        [0.001, 0],
      ]),
    ).toBe(true);
    expect(
      selfIntersects([
        [0, 0],
        [0.001, 0],
        [0.002, 0],
      ]),
    ).toBe(true);
    expect(contains(ell, 0.0005, 0.0015)).toBe(true);
    expect(contains(ell, 0.0015, 0.0015)).toBe(false); // the L's notch
  });

  it("formats areas and lengths in US and metric units", () => {
    expect(formatArea(1_000_000)).toBe("247.1 acres (100.0 ha)");
    expect(formatArea(17_000)).toBe("4.20 acres (1.70 ha)");
    expect(formatArea(2000)).toBe("0.49 acres (21,528 ft², 2,000 m²)");
    expect(formatLength(1000)).toBe("3,281 ft (1,000 m)");
  });

  it("places points in the 3D land frame (east, south in metres)", () => {
    const [x, z] = toLandFrame([-112.4, 34.61], 34.6, -112.4);
    expect(x).toBeCloseTo(0, 6);
    expect(z).toBeCloseTo(-1113.2, 1); // north is -z
  });
});

describe("boundary files", () => {
  it("reads the largest polygon from GeoJSON", () => {
    const fc = {
      type: "FeatureCollection",
      features: [
        { type: "Feature", geometry: { type: "Point", coordinates: [0, 0] } },
        {
          type: "Feature",
          geometry: { type: "Polygon", coordinates: [[...SQUARE, SQUARE[0]]] },
        },
        {
          type: "Feature",
          geometry: {
            type: "MultiPolygon",
            coordinates: [
              [
                [
                  [0, 0],
                  [0.0001, 0],
                  [0, 0.0001],
                  [0, 0],
                ],
              ],
            ],
          },
        },
      ],
    };
    expect(ringFromFile("lot.geojson", JSON.stringify(fc))).toEqual(SQUARE);
  });

  it("reads KML outlines (Google Earth exports)", () => {
    const coords = [...SQUARE, SQUARE[0]].map(([x, y]) => `${x},${y},0`).join("\n  ");
    const kml = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Placemark>
      <Polygon><outerBoundaryIs><LinearRing><coordinates>
  ${coords}
      </coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></kml>`;
    expect(ringFromFile("lot.kml", kml)).toEqual(SQUARE);
  });

  it("says why a file has no boundary", () => {
    expect(() => ringFromFile("x.geojson", "not json")).toThrow(/isn't GeoJSON/);
    expect(() => ringFromFile("x.geojson", '{"type":"Point","coordinates":[0,0]}')).toThrow(
      /No polygon/,
    );
  });
});
