// The art direction of each biome, in the same order as BB.BIOMES (config.js). Data only.
//
// Hex values are ordinary screen colours. Arrays of three are HDR light: above 1.0 on purpose,
// because that is what blooms. Angles are in degrees; azimuth 0 is straight up the bridge and
// positive is to the right. sunAz / sunEl place the sun you see; lit = [azimuth, elevation] is
// where the light that casts the shadows comes from. It is higher and further to the side than the
// visible sun, so that shapes keep a bright and a dark side and shadows keep a sensible length.
(function (BB) {
  'use strict';

  BB.THEMES = [
    { name: 'Day', lit: [58, 42],
      zen: '#0b4db4', mid: '#2f90ea', hor: '#a5dcf5', band: [0.16, 0.62],
      sunAz: 38, sunEl: 33, glow: [0.55, 0.48, 0.34], disc: [14, 12.5, 10], discR: 1.5, moon: 0,
      cloud: { lit: '#ffffff', dark: '#7fa6d2', cover: 0.7, soft: 0.2, scale: 0.9, speed: 0.012, bank: 0.2 },
      stars: 0, aurora: 0,
      sun: '#ffedd0', sunI: 2.7, env: 0.85, fill: '#9fd0ff', fillI: 0.35, rim: ['#bfe4ff', 0.3],
      fog: [70, 330], haze: '#a5dcf5', mist: [0.0005, 0.12], fogSun: [0.24, 0.2, 0.12], fogTight: 5,
      deep: '#03477f', shallow: '#12a6bd', wave: 0.85, glitter: [3.4, 3.2, 2.8], bio: [0, 0, 0], lava: 0,
      steel: '#d8412a', road: '#6a7079', wet: 0.16, puddle: 0.0, lamp: [0, 0, 0], string: 0, snow: 0,
      expo: 1.0, sat: 1.12, con: 1.04, lift: [0.0, 0.006, 0.02], gain: [1.02, 1.0, 0.98], rays: 0.35,
      precip: null, isle: 'tropic', birds: '#ffffff', boats: true, city: '#7fa8cc', cityLit: 0, bolts: false },

    { name: 'Sunset', lit: [38, 25],
      zen: '#1c2566', mid: '#c2507a', hor: '#ffa95e', band: [0.17, 0.6],
      sunAz: 5, sunEl: 4.6, glow: [1.05, 0.36, 0.1], disc: [17, 8, 2.6], discR: 3.1, moon: 0,
      cloud: { lit: '#ffb489', dark: '#5b3270', cover: 0.5, soft: 0.26, scale: 0.75, speed: 0.008, bank: 0.2 },
      stars: 0.12, aurora: 0,
      sun: '#ff9048', sunI: 2.5, env: 0.8, fill: '#7d62e0', fillI: 0.6, rim: ['#ff9d6a', 0.55],
      fog: [80, 350], haze: '#e07a62', mist: [0.0011, 0.1], fogSun: [0.6, 0.2, 0.02], fogTight: 14,
      deep: '#131d4e', shallow: '#a8486c', wave: 0.7, glitter: [9, 4, 1.3], bio: [0, 0, 0], lava: 0,
      steel: '#b9341f', road: '#5a5560', wet: 0.5, puddle: 0.35, lamp: [2.8, 1.6, 0.6], string: 0.7, snow: 0,
      expo: 1.02, sat: 1.12, con: 1.06, lift: [0.02, 0.0, 0.03], gain: [1.04, 0.98, 0.98], rays: 0.5,
      precip: null, isle: 'tropic', birds: '#2a1626', boats: true, city: '#5a2c55', cityLit: 0.7, bolts: false },

    { name: 'Frost', lit: [46, 31],
      zen: '#0c2c58', mid: '#3f86b4', hor: '#f3cfd0', band: [0.13, 0.62],
      sunAz: 13, sunEl: 7.5, glow: [0.5, 0.33, 0.31], disc: [14, 11, 10], discR: 1.7, moon: 0,
      cloud: { lit: '#fff1ee', dark: '#6f94b8', cover: 0.66, soft: 0.24, scale: 0.8, speed: 0.01, bank: 0.13 },
      stars: 0.25, aurora: 0.85,
      sun: '#ffe2d6', sunI: 2.0, env: 0.95, fill: '#7fc4ff', fillI: 0.55, rim: ['#d6f0ff', 0.45],
      fog: [60, 320], haze: '#c3cfe0', mist: [0.0016, 0.09], fogSun: [0.26, 0.14, 0.11], fogTight: 7,
      deep: '#06344f', shallow: '#3fa7b8', wave: 0.6, glitter: [8, 7, 7], bio: [0, 0, 0], lava: 0,
      steel: '#a8362a', road: '#7e8792', wet: 0.42, puddle: 0.25, lamp: [1.0, 0.75, 0.45], string: 0, snow: 1,
      expo: 1.0, sat: 1.08, con: 1.03, lift: [0.0, 0.01, 0.03], gain: [0.99, 1.0, 1.03], rays: 0.34,
      precip: 'snow', isle: 'ice', birds: '#ffffff', boats: true, city: '#8fa6c4', cityLit: 0.35, bolts: false },

    { name: 'Night', lit: [-40, 40],
      zen: '#02040f', mid: '#0a1a45', hor: '#2f3f80', band: [0.14, 0.7],
      sunAz: -8, sunEl: 9.5, glow: [0.22, 0.3, 0.6], disc: [1.15, 1.3, 1.62], discR: 4.6, moon: 1,
      cloud: { lit: '#8fa6e6', dark: '#0a1330', cover: 0.6, soft: 0.2, scale: 0.8, speed: 0.008, bank: 0.1 },
      stars: 1, aurora: 0,
      sun: '#9dbaff', sunI: 0.85, env: 0.62, fill: '#6b4fd0', fillI: 0.35, rim: ['#7f9dff', 0.6],
      fog: [60, 330], haze: '#1c2a5e', mist: [0.0018, 0.1], fogSun: [0.1, 0.16, 0.36], fogTight: 10,
      deep: '#010a1e', shallow: '#0c3f6e', wave: 0.75, glitter: [2.6, 3.1, 4.4], bio: [0.04, 1.1, 1.5], lava: 0,
      steel: '#7c2a38', road: '#444a5c', wet: 0.9, puddle: 0.7, lamp: [5.4, 3.1, 1.25], string: 0.62, snow: 0,
      expo: 1.12, sat: 1.16, con: 1.07, lift: [0.0, 0.004, 0.03], gain: [0.97, 1.0, 1.08], rays: 0.55,
      precip: null, isle: 'tropic', birds: null, boats: true, city: '#10193c', cityLit: 2.0, bolts: false },

    { name: 'Storm', lit: [42, 50],
      zen: '#0f171d', mid: '#33474a', hor: '#8ea79c', band: [0.12, 0.6],
      sunAz: 14, sunEl: 15, glow: [0.18, 0.24, 0.2], disc: [0, 0, 0], discR: 0, moon: 0,
      cloud: { lit: '#a7bdb2', dark: '#141d22', cover: 0.3, soft: 0.42, scale: 0.62, speed: 0.05, bank: 0.2 },
      stars: 0, aurora: 0,
      sun: '#d2ece0', sunI: 1.0, env: 0.85, fill: '#5f9fb0', fillI: 0.35, rim: ['#b9dccf', 0.5],
      fog: [45, 270], haze: '#7d958c', mist: [0.0034, 0.07], fogSun: [0.05, 0.08, 0.06], fogTight: 4,
      deep: '#06272a', shallow: '#2d8470', wave: 1.7, glitter: [1.2, 1.5, 1.4], bio: [0, 0, 0], lava: 0,
      steel: '#a33824', road: '#50585a', wet: 1.0, puddle: 0.9, lamp: [5.4, 3.7, 1.9], string: 0.3, snow: 0,
      expo: 1.08, sat: 1.08, con: 1.1, lift: [0.0, 0.01, 0.016], gain: [1.0, 1.02, 1.0], rays: 0.2,
      precip: 'rain', isle: 'tropic', birds: null, boats: true, city: '#4b5f5c', cityLit: 1.0, bolts: true },

    { name: 'Ember', lit: [34, 28],
      zen: '#0a0716', mid: '#3d1230', hor: '#d9501f', band: [0.12, 0.55],
      sunAz: 4, sunEl: 5.5, glow: [1.2, 0.3, 0.06], disc: [20, 5.2, 1.0], discR: 3.4, moon: 0,
      cloud: { lit: '#b04a2c', dark: '#120a18', cover: 0.34, soft: 0.34, scale: 0.7, speed: 0.022, bank: 0.24 },
      stars: 0, aurora: 0,
      sun: '#ffa074', sunI: 2.0, env: 0.62, fill: '#4f6bff', fillI: 0.95, rim: ['#7f9cff', 0.85],
      fog: [60, 310], haze: '#74283a', mist: [0.0018, 0.09], fogSun: [0.7, 0.19, 0.03], fogTight: 9,
      deep: '#120303', shallow: '#c73a08', wave: 0.6, glitter: [9, 2.6, 0.5], bio: [0, 0, 0], lava: 1,
      steel: '#4a2a2a', road: '#464858', wet: 0.34, puddle: 0.2, lamp: [4.6, 1.6, 0.36], string: 0.5, snow: 0,
      expo: 1.06, sat: 1.1, con: 1.08, lift: [0.008, 0.002, 0.022], gain: [1.03, 0.98, 0.99], rays: 0.55,
      precip: 'ember', isle: 'volcano', birds: null, boats: false, city: '#38100e', cityLit: 1.1, bolts: false }
  ];
})(window.BB);
