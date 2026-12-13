export interface ChartSeries {
  id: string;
  label: string;
  /** Light- and dark-surface steps of the same hue. */
  color: { light: string; dark: string };
  values: number[];
  group: number;
}

/** The reference categorical palette, in its fixed order (dataviz skill, palette.md). */
export const SERIES_COLORS = [
  { light: "#2a78d6", dark: "#3987e5" }, // blue
  { light: "#eb6834", dark: "#d95926" }, // orange
  { light: "#1baf7a", dark: "#199e70" }, // aqua
  { light: "#eda100", dark: "#c98500" }, // yellow
  { light: "#e87ba4", dark: "#d55181" }, // magenta
];
