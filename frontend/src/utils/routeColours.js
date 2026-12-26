/**
 * One colour per bus of an optimisation, the same in every map and list of it. Twelve colours that differ for
 * people with the common kinds of colour blindness as well as possible; with more buses they repeat, and the
 * bus code next to each colour tells them apart.
 */
export const ROUTE_COLOURS = [
  '#1f77b4',
  '#d95f02',
  '#1b9e77',
  '#7570b3',
  '#e7298a',
  '#66a61e',
  '#a6761d',
  '#0b5d84',
  '#b2182b',
  '#4d4d4d',
  '#8c6bb1',
  '#bf812d',
];

export const routeColour = (index) => ROUTE_COLOURS[(index ?? 0) % ROUTE_COLOURS.length];
