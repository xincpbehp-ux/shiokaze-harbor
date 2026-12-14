/**
 * Shared world layout + colour palette.
 * Axes: +X = east (right when looking inland), +Z = sea / south, -Z = inland / mountain.
 * The camera lives on the sea side looking back toward town: town at z <= -10, harbor basin at z in [-8, 24].
 * Sea level y = 0. Quay/land top y = 1.0. Pier deck y = 1.35.
 */

export const INK = '#2b2438';

export const PALETTE = {
  // ink & neutrals
  ink: INK,
  inkSoft: '#3a3348',
  black: '#2b2b33',
  white: '#f5f1e8',
  paper: '#fbf4e6',
  cream: '#f2e9d8',
  // warm accents
  vermilion: '#e0503a',
  vermilionDark: '#b63a2c',
  red: '#d9433a',
  redDark: '#9c302d',
  orange: '#f08a3c',
  yellow: '#f2c84b',
  gold: '#e8b54a',
  // cool accents
  indigo: '#2e4a6b',
  indigoDeep: '#1f3550',
  teal: '#2e7f86',
  tealDeep: '#205a63',
  seaBlue: '#3d7fa8',
  skyLightBlue: '#7cc4e8',
  purple: '#8a6fb0',
  pink: '#f2a7b8',
  // natural materials
  wood: '#b98a5e',
  woodLight: '#d6ac7c',
  woodDark: '#7e5a3c',
  woodDeep: '#5a4030',
  stone: '#9b9a94',
  stoneLight: '#c8c4b8',
  stoneDark: '#6c6d6e',
  rope: '#c9a97a',
  ropeDark: '#9a7c55',
  // roofs
  roof: '#3c4658',
  roofDark: '#2c3443',
  roofRed: '#9c4b3f',
  roofBrown: '#6b4a3c',
  // walls
  wall: '#ede4d0',
  wallWarm: '#e9cfae',
  wallPink: '#e8b9a8',
  wallBlue: '#c7dbe3',
  wallMint: '#cfe0cf',
  wallYellow: '#f0dfae',
  // greenery
  green: '#4f8a5b',
  greenDark: '#2f5c43',
  greenLight: '#8ab86a',
  pine: '#2f5d4a',
  // glass & metal
  glass: '#8fc4ce',
  glassDark: '#3d6373',
  metal: '#8a929c',
  metalDark: '#5a6470',
  // light
  lampWarm: '#ffd28a',
  lampOrange: '#ffb45c',
  lampHot: '#ffe9b8',
  foam: '#f6fbff',
} as const;

export const LAYOUT = {
  /** Sea surface height. Everything floating sits at y≈0. */
  seaLevel: 0,
  /** Top surface of the stone quay / town ground. */
  landY: 1.0,
  /** Quay edge facing the sea: land is z < quayFrontZ, harbor water is z > quayFrontZ. */
  quayFrontZ: -8,
  quayBackZ: -42,
  quayMinX: -44,
  quayMaxX: 40,

  /** Main wooden pier: runs from the quay out to sea; T-shaped head at the far end. */
  pier: {
    deckY: 1.35,
    centerX: -5.5,
    halfW: 4.5, // deck spans x [-10, -1]
    startZ: -8,
    endZ: 22,
    headHalfW: 8.5, // head spans x [-14, 3]
    headStartZ: 18,
    headEndZ: 23.5,
    postSpacing: 4.2,
  },

  /** Lighthouse on the rocky headland to the left. `y` is the base (rock top). */
  lighthouse: {
    x: -37,
    y: 4.4,
    z: -2.5,
    towerHeight: 11.2,
  },

  /** Rock headland under the lighthouse. */
  headland: { x: -38, z: -2, radius: 11, topY: 4.2 },

  /** Town footprint: buildings line the promenade in front of the quay. */
  town: {
    minX: -28,
    maxX: 36,
    frontZ: -10.5, // facades face +Z, promenade is z ∈ [-10.5, -8]
    backZ: -32,
    streetZ: -17,
  },

  /** Small shrine + torii on the left end of town. */
  shrine: { x: -28.5, z: -13.5, y: 1.0 },

  /** Hero moored fishing boats (sea-level origin, bow toward +Z when rotationY = 0). */
  boats: {
    hero: { x: 2.6, z: 10.5, rotY: 0.06, scale: 1.0 },
    second: { x: -16.4, z: 12.2, rotY: 2.92, scale: 1.12 },
    skiffA: { x: 6.2, z: 21.2, rotY: 0.5, scale: 1.0 },
    skiffB: { x: -22.5, z: 9.2, rotY: -0.35, scale: 1.0 },
  },

  /** Kitten on the pier near the hero boat. */
  cat: { x: -2.2, y: 1.35, z: 12.2, rotY: -0.5 },

  /** Fish market stall on the promenade close to the pier root. */
  fishMarket: { x: 4.6, z: -10.2 },

  /** Red-beacon breakwater arm on the right, curving out from the shore. */
  breakwater: { startX: 32, startZ: -7.5, endX: 40, endZ: 10, y: 1.5 },

  /** Road / camera target region. */
  center: { x: 0, y: 3.2, z: -8 },
} as const;

/** Roughly where buildings may go (so props avoid overlapping facades). */
export const TOWN_BAND = {
  frontRowZ: [-16.5, -10.5] as [number, number],
  backRowZ: [-27, -18.5] as [number, number],
  backHillZ: [-48, -29] as [number, number],
};
