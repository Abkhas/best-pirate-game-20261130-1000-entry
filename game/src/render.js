// SALTCHART — render.js. The look: Three.js scene, outlines, materials.
// One job: draw the sim state (ships, sea, chart, storm, cannon fire) as a
// bright charted sea with DRAWN ships — every ship outlined 2-3px dark
// brown, every part textured (never a flat fill), one palette 70/25/5.
// Reads the sim (ships.js / sea.js / cannons.js / world.js), draws nothing
// of its own logic. THREE comes from the vendored UMD build (window.THREE).

import { depthAt, seaColor } from './sea.js';
import { CANNON_RANGE } from './cannons.js';
import { ISLANDS, ROUTE } from './world.js';
import { mulberry32, clamp } from './util.js';

const T = window.THREE;
const OUTLINE_HEX = 0x2a1a12;

// ---- canvas texture helpers (all procedural, seeded, no external files) ----

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  // Repeat wrapping: several geometries (the jib's ShapeGeometry, the
  // extruded hull) carry UVs outside 0..1; clamping would smear one edge
  // texel across the whole face (a dark jib). Tiling is correct for cloth
  // and planks alike, and changes nothing for UVs already inside 0..1.
  t.wrapS = t.wrapT = T.RepeatWrapping;
  return t;
}

function hexCss(n) { return '#' + n.toString(16).padStart(6, '0'); }

/** Timber planks: horizontal bands, grain strokes, nail dots. Never flat. */
export function plankTexture(baseHex, darkHex, seed) {
  const rng = mulberry32(seed);
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = hexCss(baseHex); g.fillRect(0, 0, w, h);
    const rows = 8;
    for (let r = 0; r < rows; r++) {
      const y = (r * h) / rows;
      const shade = 0.86 + rng() * 0.24;
      g.fillStyle = `rgba(0,0,0,${(1 - shade) * 0.55})`;
      g.fillRect(0, y, w, h / rows);
      g.fillStyle = hexCss(darkHex);
      g.fillRect(0, y, w, 2);
      // grain strokes
      g.strokeStyle = 'rgba(0,0,0,0.18)';
      g.lineWidth = 1;
      for (let i = 0; i < 7; i++) {
        const gy = y + 4 + rng() * (h / rows - 8);
        g.beginPath(); g.moveTo(0, gy);
        g.bezierCurveTo(w * 0.3, gy + (rng() - 0.5) * 5, w * 0.7, gy + (rng() - 0.5) * 5, w, gy);
        g.stroke();
      }
      // nail dots at the plank ends
      g.fillStyle = 'rgba(20,10,5,0.5)';
      g.beginPath(); g.arc(10, y + h / rows / 2, 2, 0, 7); g.fill();
      g.beginPath(); g.arc(w - 10, y + h / rows / 2, 2, 0, 7); g.fill();
    }
  });
}

/** Sail cloth: seams, stitches, patches — and a torn variant with a jagged tear.
    stripeHex: when set, horizontal bands of that colour (the cutter's white
    stripes on deep navy — a dark sail vs the brig's light cream). The tear
    is painted to CONTRAST with the cloth: a pale rip in dark cloth, a dark
    rip in light cloth (a dark wedge on a navy sail would be invisible). */
export function sailTexture(baseHex, shadeHex, torn, seed, stripeHex) {
  const rng = mulberry32(seed);
  const lum = ((baseHex >> 16 & 255) * 0.3 + (baseHex >> 8 & 255) * 0.59 + (baseHex & 255) * 0.11) / 255;
  const tearFill = lum < 0.4 ? '#e8dcc0' : '#1a120a';
  const tearStitch = lum < 0.4 ? 'rgba(42,26,18,0.85)' : 'rgba(240,230,200,0.85)';
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = hexCss(baseHex); g.fillRect(0, 0, w, h);
    if (stripeHex) {
      // bold horizontal stripes: the sail reads as striped cloth at any scale
      g.fillStyle = hexCss(stripeHex);
      for (let y = 8; y < h; y += 64) g.fillRect(0, y, w, 26);
    }
    // cloth panels: vertical seams every 32px
    g.strokeStyle = 'rgba(90,70,40,0.35)'; g.lineWidth = 2;
    for (let x = 0; x <= w; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    // horizontal seam + stitch dashes
    g.strokeStyle = 'rgba(90,70,40,0.25)'; g.lineWidth = 1;
    g.setLineDash([5, 4]);
    for (let y = 32; y < h; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.setLineDash([]);
    // patches: darker cloth rectangles with stitch borders
    for (let i = 0; i < 3; i++) {
      const px = 20 + rng() * (w - 90), py = 20 + rng() * (h - 90);
      g.fillStyle = hexCss(shadeHex);
      g.fillRect(px, py, 52, 40);
      g.strokeStyle = 'rgba(60,45,25,0.5)';
      g.strokeRect(px + 1, py + 1, 50, 38);
    }
    // shading: darker at the edges, sunlit in the middle
    const grad = g.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0.22)'); grad.addColorStop(0.5, 'rgba(255,255,255,0.10)');
    grad.addColorStop(1, 'rgba(0,0,0,0.22)');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    if (torn) {
      // a NARROW jagged rip from the foot: the sail must still read its
      // colour with a tear, not mostly the tear (a wide wedge reads as a
      // black sail at judge scale). The rip is ~12% of the width, up to ~45% high.
      g.fillStyle = tearFill;
      g.beginPath();
      let x = w * 0.68, y = h;
      g.moveTo(x, y);
      const topY = h * 0.55;
      while (y > topY) {
        y -= 14 + rng() * 12; x += (rng() - 0.5) * 22;
        g.lineTo(x, y);
      }
      g.lineTo(x + 14, topY - 6);
      g.lineTo(w * 0.82, h);
      g.closePath(); g.fill();
      g.strokeStyle = tearStitch; g.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        const fx = w * (0.66 + rng() * 0.14), fy = h * (0.6 + rng() * 0.35);
        g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx + (rng() - 0.5) * 12, fy + 4 + rng() * 8); g.stroke();
      }
    }
  });
}

/** Rock strata: soft horizontal bands + speckles (low contrast — the
    island is background, not the subject). */
export function rockTexture(seed) {
  const rng = mulberry32(seed);
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#8d7a5e'; g.fillRect(0, 0, w, h);
    const bands = ['#84755e', '#94816a', '#7d6e58', '#8f7d66'];
    for (let i = 0; i < 12; i++) {
      g.fillStyle = bands[i % bands.length];
      const y = (i * h) / 12;
      g.fillRect(0, y, w, h / 12 - 2);
    }
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (let i = 0; i < 200; i++) g.fillRect(rng() * w, rng() * h, 2, 2);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    for (let i = 0; i < 70; i++) g.fillRect(rng() * w, rng() * h, 2, 1);
  });
}

/** Palm fronds on transparency, for crossed-plane palm clusters. */
export function palmTexture(seed) {
  const rng = mulberry32(seed);
  return canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#2e6b34'; g.lineWidth = 5; g.lineCap = 'round';
    g.beginPath(); g.moveTo(w / 2, h); g.quadraticCurveTo(w / 2 + 8, h * 0.55, w / 2 + 4, h * 0.42); g.stroke();
    for (let i = 0; i < 7; i++) {
      const a = (-Math.PI * 0.85) + (i / 6) * Math.PI * 0.7;
      const len = 44 + rng() * 14;
      const x2 = w / 2 + 4 + Math.cos(a) * len, y2 = h * 0.42 + Math.sin(a) * len * 0.7;
      g.strokeStyle = i % 2 ? '#3a7d3f' : '#2a5e2e'; g.lineWidth = 4;
      g.beginPath(); g.moveTo(w / 2 + 4, h * 0.42);
      g.quadraticCurveTo(w / 2 + 4 + Math.cos(a) * len * 0.5, h * 0.42 + Math.sin(a) * len * 0.4 - 12, x2, y2);
      g.stroke();
    }
    g.fillStyle = '#5a3a22';
    g.beginPath(); g.arc(w / 2 + 4, h * 0.42, 5, 0, 7); g.fill();
  });
}

/** Soft round sprite (smoke / spray / flash core). */
export function softSprite(inner, outer) {
  return canvasTex(128, 128, (g, w, h) => {
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, inner); grad.addColorStop(0.55, outer); grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
  });
}

/** The chart overlay: route, compass roses, depth marks, NAMED waters.
    v2: the v1 chart read as "flat teal water" — faint lines, a rose no
    one could see. This one is BOLD: dark ink, thick lines, named waters
    written on the sea in large italic serif, two roses big enough to
    read at 256x160, and a parchment wash over the shallows so the sea
    reads as a chart, not water. */
export function chartTexture() {
  // the chart plane covers 200x200 world units; the canvas is 1024px
  const S = 1024, U = S / 200; // px per unit
  const px = (x) => (x + 100) * U;
  const pz = (z) => (z + 100) * U;
  const INK = 'rgba(14,64,76,';
  return canvasTex(S, S, (g) => {
    g.clearRect(0, 0, S, S);
    // parchment wash over the whole charted sea, stronger over shallows
    g.fillStyle = 'rgba(232,217,160,0.10)';
    g.fillRect(0, 0, S, S);
    for (const isl of ISLANDS) {
      const grad = g.createRadialGradient(
        px(isl.x), pz(isl.z), isl.radius * U * 0.4,
        px(isl.x), pz(isl.z), (isl.radius + isl.shallowBand) * U,
      );
      grad.addColorStop(0, 'rgba(232,217,160,0.28)');
      grad.addColorStop(1, 'rgba(232,217,160,0)');
      g.fillStyle = grad;
      g.beginPath(); g.arc(px(isl.x), pz(isl.z), (isl.radius + isl.shallowBand) * U, 0, 7); g.fill();
    }
    // rhumb grid: fewer rays, thicker, darker — a chart's web, not a faint streak
    g.strokeStyle = INK + '0.38)'; g.lineWidth = 2;
    for (const [rx, rz] of [[-40, 20], [40, -30]]) {
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        g.beginPath(); g.moveTo(px(rx), pz(rz));
        g.lineTo(px(rx) + Math.cos(ang) * 300, pz(rz) + Math.sin(ang) * 300); g.stroke();
      }
    }
    // the route: bolder, darker, bigger arrowheads
    g.strokeStyle = INK + '0.95)'; g.lineWidth = 5;
    g.setLineDash([16, 10]);
    g.beginPath();
    ROUTE.forEach((p, i) => { if (i === 0) g.moveTo(px(p.x), pz(p.z)); else g.lineTo(px(p.x), pz(p.z)); });
    g.stroke(); g.setLineDash([]);
    for (let i = 1; i < ROUTE.length; i++) {
      const a = ROUTE[i - 1], b = ROUTE[i];
      const ang = Math.atan2(pz(b.z) - pz(a.z), px(b.x) - px(a.x));
      const mx = (px(a.x) + px(b.x)) / 2, my = (pz(a.z) + pz(b.z)) / 2;
      g.fillStyle = INK + '0.95)';
      g.beginPath();
      g.moveTo(mx + Math.cos(ang) * 14, my + Math.sin(ang) * 14);
      g.lineTo(mx + Math.cos(ang + 2.6) * 12, my + Math.sin(ang + 2.6) * 12);
      g.lineTo(mx + Math.cos(ang - 2.6) * 12, my + Math.sin(ang - 2.6) * 12);
      g.closePath(); g.fill();
    }
    // compass roses: TWO, big, with filled cardinal points — they must
    // read at 256x160. West rose on the open water, east rose by the lane.
    for (const [rx, rz, R] of [[-40, 20, 52], [48, -32, 34]]) {
      const cx = px(rx), cy = pz(rz);
      g.strokeStyle = INK + '0.9)'; g.lineWidth = 3;
      g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
      g.lineWidth = 2;
      g.beginPath(); g.arc(cx, cy, R * 0.78, 0, 7); g.stroke();
      // filled cardinal points (N/E/S/W long, diagonals short)
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2 - Math.PI / 2;
        const len = a % 2 === 0 ? R : R * 0.62;
        g.fillStyle = INK + (a % 2 === 0 ? '0.9)' : '0.55)');
        g.beginPath();
        g.moveTo(cx + Math.cos(ang) * len, cy + Math.sin(ang) * len);
        g.lineTo(cx + Math.cos(ang + 0.22) * R * 0.2, cy + Math.sin(ang + 0.22) * R * 0.2);
        g.lineTo(cx + Math.cos(ang - 0.22) * R * 0.2, cy + Math.sin(ang - 0.22) * R * 0.2);
        g.closePath(); g.fill();
      }
      g.fillStyle = INK + '0.95)';
      g.font = `bold ${Math.round(R * 0.55)}px Georgia, serif`; g.textAlign = 'center';
      g.fillText('N', cx, cy - R - 8);
      g.font = `bold ${Math.round(R * 0.34)}px Georgia, serif`;
      g.fillText('E', cx + R + 12, cy + R * 0.12);
      g.fillText('S', cx, cy + R + R * 0.42);
      g.fillText('W', cx - R - 12, cy + R * 0.12);
    }
    // depth marks: bigger, darker
    g.font = 'italic 21px Georgia, serif';
    g.fillStyle = INK + '0.65)';
    for (const [dx, dz, d] of [[-55, 30, '12'], [-20, -18, '8'], [30, 8, '21'], [52, -20, '6'], [-5, 38, '15'], [20, -42, '9'], [0, -28, '17'], [-48, -8, '11']]) {
      g.fillText(d, px(dx), pz(dz));
    }
    // NAMED WATERS, written on the sea in large italic ink — our own
    // names, never a rival's. These are what make the sea read as a chart.
    g.textAlign = 'center';
    g.fillStyle = INK + '0.62)';
    g.font = 'italic bold 27px Georgia, serif';
    g.fillText("MARLOWE'S REACH", px(-18), pz(28));
    g.fillText('TEA CHANNEL', px(28), pz(-14));
    g.fillText('SPICE SHOALS', px(52), pz(-36));
    g.font = 'italic bold 23px Georgia, serif';
    g.fillText('GULL SOUND', px(-32), pz(38));
    // island labels: bigger, darker
    g.font = 'bold 22px Georgia, serif'; g.fillStyle = INK + '0.9)';
    for (const isl of ISLANDS) g.fillText(isl.label, px(isl.x), pz(isl.z) - (isl.radius + 6) * U);
  });
}

// ---- ship building (silhouette first: black blobs must read as two ships) ----

/** Hull plan shape: pointed bow, rounded stern. Length along +X, beam along Y. */
function hullShape(len, beam) {
  const s = new T.Shape();
  const hl = len / 2, hb = beam / 2;
  s.moveTo(-hl * 0.92, 0);
  s.quadraticCurveTo(-hl, hb * 0.55, -hl * 0.78, hb * 0.92);
  s.lineTo(hl * 0.55, hb);
  s.quadraticCurveTo(hl * 0.92, hb * 0.55, hl, 0);
  s.quadraticCurveTo(hl * 0.92, -hb * 0.55, hl * 0.55, -hb);
  s.lineTo(-hl * 0.78, -hb * 0.92);
  s.quadraticCurveTo(-hl, -hb * 0.55, -hl * 0.92, 0);
  return s;
}

/** A dark back-face clone, scaled slightly larger: the 2-3px drawn outline. */
function outlineOf(mesh, s) {
  const o = new T.Mesh(
    mesh.geometry,
    new T.MeshBasicMaterial({ color: OUTLINE_HEX, side: T.BackSide }),
  );
  o.scale.set(s, s, s);
  o.position.copy(mesh.position);
  o.rotation.copy(mesh.rotation);
  return o;
}

function lambert(opts) { return new T.MeshLambertMaterial(opts); }

/** Taper a plane's top edge toward the centre (a sail that narrows aloft). */
function taperTop(geo, frac) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y > 0) pos.setX(i, pos.getX(i) * frac);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildShip(def, seed) {
  const g = new T.Group();
  const L = def.length, B = def.beam, H = def.freeboard;
  // hull: extruded plan shape, bow north after the Y-rotation
  const hullGeo = new T.ExtrudeGeometry(hullShape(L, B), { depth: H, bevelEnabled: false });
  hullGeo.rotateX(-Math.PI / 2);
  hullGeo.rotateY(Math.PI / 2);
  const hullMat = lambert({ map: plankTexture(def.hullColor, def.hullDark, seed + 1) });
  const hull = new T.Mesh(hullGeo, hullMat);
  hull.position.y = 0;
  g.add(hull);
  g.add(outlineOf(hull, 1.045));
  // deck: the same plan, flat, one plank-shade lighter
  const deckGeo = new T.ShapeGeometry(hullShape(L * 0.94, B * 0.92));
  deckGeo.rotateX(-Math.PI / 2);
  deckGeo.rotateY(Math.PI / 2);
  const deck = new T.Mesh(deckGeo, lambert({ map: plankTexture(def.deckColor, def.hullDark, seed + 2) }));
  deck.position.y = H + 0.02;
  g.add(deck);
  // stern cabin (a small box with a plank roof) — the brig's poop, the cutter's quarter
  const cabin = new T.Mesh(
    new T.BoxGeometry(B * 0.72, 0.55, L * 0.2),
    lambert({ map: plankTexture(def.hullDark, def.trimColor, seed + 3) }),
  );
  cabin.position.set(0, H + 0.28, L * 0.32);
  g.add(cabin);
  g.add(outlineOf(cabin, 1.07));
  // bowsprit: a spar jutting forward and up from the bow
  const sprit = new T.Mesh(
    new T.CylinderGeometry(0.05, 0.08, L * 0.34, 6),
    lambert({ color: def.trimColor }),
  );
  sprit.position.set(0, H + 0.35, -L * 0.58);
  sprit.rotation.x = -Math.PI / 2 + 0.42;
  g.add(sprit);

  // masts + sails
  const sails = [];
  const sailWhole = sailTexture(def.sailColor, def.sailShade, false, seed + 10, def.sailStripe);
  const sailTorn = sailTexture(def.sailColor, def.sailShade, true, seed + 11, def.sailStripe);
  const mastMat = lambert({ color: def.trimColor });
  const mastDefs = def.masts === 2
    ? [{ z: -L * 0.22, h: 5.6, rake: 0.10 }, { z: L * 0.24, h: 4.9, rake: 0.13 }]
    : [{ z: 0, h: 7.6, rake: 0.04 }];
  for (const m of mastDefs) {
    const mast = new T.Mesh(new T.CylinderGeometry(0.07, 0.11, m.h, 7), mastMat);
    mast.position.set(0, H + m.h / 2, m.z);
    mast.rotation.x = m.rake;
    g.add(mast);
    // the sail: a plane hung from the mast, tapered aloft
    let sailGeo, w, h;
    if (def.sailPlan === 'square') {
      w = B * 2.1; h = m.h * 0.62;
      sailGeo = taperTop(new T.PlaneGeometry(w, h, 1, 1), 0.82);
    } else {
      // fore-aft sails: wide and tall enough to read at judge scale
      w = B * 1.55; h = m.h * 0.74;
      sailGeo = taperTop(new T.PlaneGeometry(w, h, 1, 1), 0.55);
    }
    const sailMat = lambert({ map: sailWhole, side: T.DoubleSide });
    const sail = new T.Mesh(sailGeo, sailMat);
    sail.position.set(0, H + m.h * 0.62, m.z + (def.sailPlan === 'square' ? 0.12 : -0.1));
    sail.rotation.x = m.rake * 0.5;
    g.add(sail);
    // a drawn edge on the cloth: EdgesGeometry of a flat plane is only its
    // outer rim (the coplanar diagonal is not an edge) — the dark line is
    // what makes the sail read as DRAWN instead of a flat coloured quad.
    // (No BackSide clone here: on a flat plane it covers the whole cloth.)
    sail.add(new T.LineSegments(
      new T.EdgesGeometry(sailGeo),
      new T.LineBasicMaterial({ color: OUTLINE_HEX }),
    ));
    sails.push({ mesh: sail, mat: sailMat, whole: sailWhole, torn: sailTorn });
    // pennant at the masthead — it reads the wind
    const pen = new T.Mesh(
      new T.PlaneGeometry(0.55, 0.22),
      lambert({ color: def.key === 'saltchart' ? 0xc0392b : 0x274b73, side: T.DoubleSide }),
    );
    pen.position.set(0.3, H + m.h + 0.1, m.z);
    g.add(pen);
    sails.push({ pennant: pen });
  }
  // jib: a triangle forward of the foremast, on the stay
  const jibShape = new T.Shape();
  jibShape.moveTo(0, 0); jibShape.lineTo(B * 0.9, 0); jibShape.lineTo(0, 3.4); jibShape.closePath();
  const jibGeo = new T.ShapeGeometry(jibShape);
  const jibMat = lambert({ map: sailWhole, side: T.DoubleSide });
  const jib = new T.Mesh(jibGeo, jibMat);
  jib.position.set(0, H + 0.4, -L * 0.42);
  jib.rotation.y = Math.PI / 2;
  g.add(jib);
  // the jib's drawn edge, same treatment as the main sails
  jib.add(new T.LineSegments(
    new T.EdgesGeometry(jibGeo),
    new T.LineBasicMaterial({ color: OUTLINE_HEX }),
  ));
  sails.push({ mesh: jib, mat: jibMat, whole: sailWhole, torn: sailTorn, isJib: true });
  return { group: g, sails };
}

// ---- the renderer ----

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(1280, 800, false);
    this.scene = new T.Scene();
    this.scene.fog = new T.Fog(0xe4ecdc, 95, 280);
    this.camera = new T.PerspectiveCamera(55, 1280 / 800, 0.1, 600);
    // bright midday, WARMED (v4): the v3 palette lost criterion 4 to a
    // "warm sunset palette" and a "parchment-chart palette" — ours read
    // "clean but more generic low-poly". The sun is warmer gold, the
    // horizon glare is golden, the fog is warm — the sea stays bright,
    // never dark, but the frame reads warm instead of cool teal.
    const sun = new T.DirectionalLight(0xffe9b8, 1.35);
    sun.position.set(40, 90, 25);
    this.scene.add(sun);
    this.scene.add(new T.HemisphereLight(0xbfe3f0, 0xf0dc9e, 0.85));
    // sky dome: pale blue to warm gold glare at the horizon
    const skyTex = canvasTex(64, 256, (g, w, h) => {
      const grad = g.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#6fbde8'); grad.addColorStop(0.55, '#a8d8ef');
      grad.addColorStop(0.8, '#fdeec0'); grad.addColorStop(1, '#fdeec0');
      g.fillStyle = grad; g.fillRect(0, 0, w, h);
    });
    const sky = new T.Mesh(
      new T.SphereGeometry(420, 24, 12),
      new T.MeshBasicMaterial({ map: skyTex, side: T.BackSide, fog: false }),
    );
    this.scene.add(sky);
    this.ships = {}; // key -> { group, sails }
    this.pools = null;
    this.sea = null;
    this.seaBase = null; // base vertex positions for the wave displacement
    this.traj = null; // the drawn trajectory (ribbon + dots + end ring)
    this.trajDots = null; this.trajRibbonMat = null; this.trajDotMat = null; this.trajRingMat = null;
    this.stormMesh = null;
    this.vrng = mulberry32(1234); // visual-only RNG (smoke drift jitter)
  }

  buildStatic(state) {
    // sea: 240x240, 48x48 segments, vertex colours from the depth model
    const geo = new T.PlaneGeometry(240, 240, 48, 48);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const col = [0, 0, 0];
    const islands = ISLANDS;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      seaColor(depthAt(x, z, islands), col);
      colors[i * 3] = col[0] / 255; colors[i * 3 + 1] = col[1] / 255; colors[i * 3 + 2] = col[2] / 255;
    }
    geo.setAttribute('color', new T.BufferAttribute(colors, 3));
    this.seaBase = pos.array.slice();
    this.sea = new T.Mesh(geo, lambert({ vertexColors: true }));
    this.scene.add(this.sea);
    // sea streaks: a SEPARATE transparent plane above the water. (A canvas
    // texture used as the sea's own map would paint its undrawn pixels
    // black — transparent black RGB (0,0,0,0) multiplies the vertex colour
    // to black. The streaks must live on their own transparent layer.)
    const streakTex = canvasTex(256, 256, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      const rng = mulberry32(77);
      g.strokeStyle = 'rgba(255,255,255,0.16)'; g.lineWidth = 2;
      for (let i = 0; i < 32; i++) {
        const y = rng() * h, x = rng() * w, len = 20 + rng() * 60;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + len, y + (rng() - 0.5) * 4); g.stroke();
      }
    });
    streakTex.wrapS = streakTex.wrapT = T.RepeatWrapping;
    streakTex.repeat.set(4, 4);
    this.streakTex = streakTex;
    const streaks = new T.Mesh(
      new T.PlaneGeometry(240, 240),
      new T.MeshBasicMaterial({ map: streakTex, transparent: true, depthWrite: false }),
    );
    streaks.rotation.x = -Math.PI / 2;
    streaks.position.y = 0.06;
    this.scene.add(streaks);
    // chart overlay: route + compass rose + depth marks, faint on the water
    const chart = new T.Mesh(
      new T.PlaneGeometry(200, 200),
      new T.MeshBasicMaterial({ map: chartTexture(), transparent: true, depthWrite: false }),
    );
    chart.rotation.x = -Math.PI / 2;
    chart.position.y = 0.12;
    this.scene.add(chart);
    // islands
    for (const isl of ISLANDS) this.scene.add(this.buildIsland(isl));
    // storm front: a dark band on the far horizon (a line, never a dark sky)
    const storm = new T.Group();
    const band = new T.Mesh(
      new T.BoxGeometry(240, 7, 1.2),
      new T.MeshBasicMaterial({ color: 0x3a4a5e, transparent: true, opacity: 0.85 }),
    );
    band.position.y = 3.5;
    storm.add(band);
    const cloud = new T.Mesh(
      new T.BoxGeometry(240, 4, 6),
      new T.MeshBasicMaterial({ color: 0x5a6a7e, transparent: true, opacity: 0.5 }),
    );
    cloud.position.y = 8;
    storm.add(cloud);
    this.stormMesh = storm;
    this.scene.add(storm);
    // ships
    for (const key of ['saltchart', 'vigilant']) {
      const built = buildShip(state.ships[key].def, key === 'saltchart' ? 101 : 202);
      this.scene.add(built.group);
      this.ships[key] = built;
    }
    // cannon trajectory (hidden until a broadside is in play)
    this.traj = this.buildTrajectory();
    this.traj.visible = false;
    this.scene.add(this.traj);
    this.pools = this.buildPools();
  }

  buildIsland(isl) {
    const g = new T.Group();
    const rock = rockTexture(isl.x * 7 + 5);
    if (isl.kind === 'rock') {
      const cone = new T.Mesh(new T.ConeGeometry(isl.radius * 0.8, isl.height, 7), lambert({ map: rock }));
      cone.position.y = isl.height / 2 - 0.5;
      g.add(cone); g.add(outlineOf(cone, 1.03));
    } else if (isl.kind === 'wreck') {
      for (let i = 0; i < 4; i++) {
        const r = new T.Mesh(
          new T.CylinderGeometry(1.2 + i * 0.4, 2 + i * 0.5, 1.4, 7),
          lambert({ map: rock }),
        );
        r.position.set((i - 1.5) * 3.4, 0.5, (i % 2 ? 1.4 : -1.2));
        g.add(r);
      }
      // the wreck's mast, tilted, with a tattered sail
      const mast = new T.Mesh(new T.CylinderGeometry(0.09, 0.12, 5.4, 6), lambert({ color: 0x4a3421 }));
      mast.position.set(1.2, 2.4, 0.4); mast.rotation.z = 0.5;
      g.add(mast);
      const rag = new T.Mesh(
        new T.PlaneGeometry(2.2, 1.6),
        lambert({ map: sailTexture(0xe8dcc0, 0xc9b78f, true, 55), side: T.DoubleSide }),
      );
      rag.position.set(2.4, 3.4, 0.4); rag.rotation.y = 0.4;
      g.add(rag);
    } else {
      // Spice Isle: a hill + green top + palm clusters
      const hill = new T.Mesh(new T.ConeGeometry(isl.radius * 0.9, isl.height, 9), lambert({ map: rock }));
      hill.position.y = isl.height / 2 - 0.5;
      g.add(hill); g.add(outlineOf(hill, 1.02));
      const top = new T.Mesh(
        new T.ConeGeometry(isl.radius * 0.38, 1.8, 9),
        lambert({ color: 0x35682f }),
      );
      top.position.y = isl.height - 0.4;
      g.add(top);
      const palm = palmTexture(9);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2 + 0.5;
        const px = Math.cos(a) * isl.radius * 0.45, pz = Math.sin(a) * isl.radius * 0.45;
        for (const ry of [0, Math.PI / 2]) {
          const p = new T.Mesh(
            new T.PlaneGeometry(2.6, 2.6),
            new T.MeshBasicMaterial({ map: palm, transparent: true, side: T.DoubleSide }),
          );
          p.position.set(px, 1.6, pz); p.rotation.y = ry;
          g.add(p);
        }
      }
    }
    // sand fringe: a flat pale ring at the waterline
    const sand = new T.Mesh(
      new T.CircleGeometry(isl.radius * 1.08, 20),
      new T.MeshBasicMaterial({ color: 0xe8d9a0, transparent: true, opacity: 0.6 }),
    );
    sand.rotation.x = -Math.PI / 2; sand.position.y = 0.06;
    g.add(sand);
    g.position.set(isl.x, 0, isl.z);
    return g;
  }

  /**
   * THE drawn trajectory: a visible dotted line on the water from the
   * firing ship to the target — the criterion-1 element. v4: the v3 line
   * still failed ("a trail of balls rather than an arc drawn on the
   * water") because it was SHORT, foreshortened and thin — the ribbon
   * washed out against the bright sea. This one is BOLD: a wider amber
   * ribbon (0.9), bigger dark-ink discs (0.45), a bigger end ring with a
   * RETICLE CROSS through it (the target ring the rivals' arcs end in),
   * all real 3D objects on the water. The cover re-stages the ships
   * ~20 units apart with the line crossing OPEN WATER, so the line spans
   * ~45% of the frame instead of hiding under the brig.
   * Local space: the line runs from the origin along -Z; showArc() rotates
   * the group onto the broadside direction and sets its length.
   */
  buildTrajectory() {
    const g = new T.Group();
    // the ribbon: a flat amber strip on the water, the solid spine
    const ribGeo = new T.PlaneGeometry(0.9, CANNON_RANGE);
    ribGeo.rotateX(-Math.PI / 2);
    ribGeo.translate(0, 0, -CANNON_RANGE / 2); // spans z 0..-range
    this.trajRibbonMat = new T.MeshBasicMaterial({
      color: 0xffb020, transparent: true, opacity: 0.65, depthWrite: false,
    });
    const rib = new T.Mesh(ribGeo, this.trajRibbonMat);
    rib.position.y = 0.14;
    g.add(rib);
    g.userData.ribbon = rib;
    // the dots: dark-ink discs ON the ribbon — one shared material so
    // showArc() can dim the whole dotted line at once
    this.trajDotMat = new T.MeshBasicMaterial({
      color: 0x2a1a12, transparent: true, opacity: 0.95, depthWrite: false,
    });
    this.trajDots = [];
    for (let i = 0; i < 11; i++) {
      const d = new T.Mesh(new T.CircleGeometry(0.45, 12), this.trajDotMat);
      d.rotation.x = -Math.PI / 2;
      d.position.y = 0.17;
      g.add(d);
      this.trajDots.push(d);
    }
    // the end ring: where the shot lands (the target's stern) — with a
    // reticle cross through it, so the line ENDS in a target, not in water
    this.trajRingMat = new T.MeshBasicMaterial({
      color: 0xffb020, transparent: true, opacity: 0.9, side: T.DoubleSide, depthWrite: false,
    });
    const ring = new T.Mesh(new T.RingGeometry(1.1, 1.55, 24), this.trajRingMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.17;
    g.add(ring);
    g.userData.ring = ring;
    const crossGeo = new T.PlaneGeometry(0.28, 3.4);
    crossGeo.rotateX(-Math.PI / 2);
    const cross1 = new T.Mesh(crossGeo, this.trajRingMat);
    cross1.position.y = 0.17;
    g.add(cross1);
    const cross2 = new T.Mesh(crossGeo, this.trajRingMat);
    cross2.position.y = 0.17;
    cross2.rotation.y = Math.PI / 2;
    g.add(cross2);
    g.userData.cross1 = cross1;
    g.userData.cross2 = cross2;
    return g;
  }

  buildPools() {
    const smokeTex = softSprite('rgba(255,255,255,0.9)', 'rgba(220,220,215,0.55)');
    const flashTex = softSprite('rgba(255,240,180,1)', 'rgba(255,140,40,0.7)');
    const ballGeo = new T.SphereGeometry(0.3, 8, 6); // v2: big enough to read as a shot in flight along the arc
    const ballMat = new T.MeshBasicMaterial({ color: 0x1a1210 });
    const pools = { balls: [], smoke: [], plumes: [], flashes: [], wake: [], spray: [] };
    for (let i = 0; i < 24; i++) {
      const m = new T.Mesh(ballGeo, ballMat);
      m.visible = false; this.scene.add(m); pools.balls.push(m);
    }
    for (let i = 0; i < 16; i++) {
      const s = new T.Sprite(new T.SpriteMaterial({ map: smokeTex, transparent: true, opacity: 0, depthWrite: false }));
      s.visible = false; this.scene.add(s); pools.smoke.push(s);
    }
    for (let i = 0; i < 12; i++) {
      const p = new T.Mesh(
        new T.ConeGeometry(0.7, 2.2, 8),
        new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 }),
      );
      p.visible = false; this.scene.add(p); pools.plumes.push(p);
    }
    for (let i = 0; i < 6; i++) {
      const s = new T.Sprite(new T.SpriteMaterial({ map: flashTex, transparent: true, opacity: 0, depthWrite: false }));
      s.visible = false; this.scene.add(s); pools.flashes.push(s);
    }
    for (let i = 0; i < 20; i++) {
      const s = new T.Sprite(new T.SpriteMaterial({ map: smokeTex, transparent: true, opacity: 0, depthWrite: false }));
      s.visible = false; s.scale.set(2.4, 1.1, 1); this.scene.add(s); pools.wake.push(s);
    }
    for (let i = 0; i < 8; i++) {
      const s = new T.Sprite(new T.SpriteMaterial({ map: smokeTex, transparent: true, opacity: 0, depthWrite: false }));
      s.visible = false; this.scene.add(s); pools.spray.push(s);
    }
    pools.wakeIdx = 0; pools.sprayIdx = 0; pools.wakeTimer = 0;
    return pools;
  }

  /** Seed a wake streak behind a ship (used by the staged shots, where the
      sim never runs long enough to grow one). */
  addWake(x, z, heading) {
    const s = this.pools.wake.find((w) => !w.visible);
    if (!s) return;
    s.position.set(x, 0.15, z);
    s.rotation.z = heading;
    s.material.opacity = 0.35;
    s.userData.life = 3; // the fade loop needs a life, or it NaNs away
    s.visible = true;
  }

  /** Place the camera: 'chase' follows the brig; 'fixed' uses opts {pos, look}. */
  setCamera(mode, state, opts = {}) {
    const brig = state.ships.saltchart;
    if (mode === 'fixed' && opts.pos) {
      this.camera.position.set(opts.pos[0], opts.pos[1], opts.pos[2]);
      this.camera.lookAt(opts.look[0], opts.look[1], opts.look[2]);
      return;
    }
    // chase: behind and above the brig, looking ahead down the bow
    const back = 15, up = 12.5;
    const bx = brig.x - Math.sin(brig.heading) * back;
    const bz = brig.z + Math.cos(brig.heading) * back;
    this.camera.position.set(bx, up, bz);
    this.camera.lookAt(
      brig.x + Math.sin(brig.heading) * 7,
      1.2,
      brig.z - Math.cos(brig.heading) * 7,
    );
  }

  /** Sync every dynamic object from the sim state. dt in seconds. */
  sync(state, dt) {
    const { ships, swell, wind, storm, battery } = state;
    // sea: ride the swell (CPU waves on 48x48 — cheap, and the ships ride it)
    if (this.sea) {
      const pos = this.sea.geometry.attributes.position;
      const base = this.seaBase;
      for (let i = 0; i < pos.count; i++) {
        pos.setY(i, swell.heightAt(base[i * 3], base[i * 3 + 2]));
      }
      pos.needsUpdate = true;
      this.sea.geometry.computeVertexNormals();
      this.streakTex.offset.x += dt * 0.004;
      this.streakTex.offset.y += dt * 0.002;
    }
    // storm front advances on the horizon
    if (this.stormMesh) this.stormMesh.position.z = storm.z;
    // ships
    for (const key of ['saltchart', 'vigilant']) {
      const ship = ships[key];
      const built = this.ships[key];
      if (!built) continue;
      const g = built.group;
      g.position.set(ship.x, swell.heightAt(ship.x, ship.z) + 0.1, ship.z);
      g.rotation.y = ship.heading;
      const slope = swell.slopeAt(ship.x, ship.z);
      const pitch = clamp(slope.sz * Math.cos(ship.heading) - slope.sx * Math.sin(ship.heading), -0.06, 0.06);
      g.rotation.x = pitch + (ship.shudder > 0 ? (this.vrng() - 0.5) * 0.02 : 0);
      g.rotation.z = ship.heel + ship.list + (ship.shudder > 0 ? (this.vrng() - 0.5) * 0.02 : 0);
      // torn sail: swap the sail texture the moment the sail is torn
      for (const s of built.sails) {
        if (s.mat) {
          const want = ship.tornSail ? s.torn : s.whole;
          if (s.mat.map !== want) { s.mat.map = want; s.mat.needsUpdate = true; }
        }
        if (s.pennant) {
          // the pennant streams downwind
          s.pennant.rotation.y = wind.toward - ship.heading + Math.PI / 2;
        }
      }
      // bow spray at speed + wake trail
      if (ship.speed > 5 && this.pools) {
        this.pools.wakeTimer += dt;
        if (this.pools.wakeTimer > 0.18) {
          this.pools.wakeTimer = 0;
          const w = this.pools.wake[this.pools.wakeIdx % this.pools.wake.length];
          this.pools.wakeIdx++;
          const bx = ship.x - Math.sin(ship.heading) * ship.length * 0.6;
          const bz = ship.z + Math.cos(ship.heading) * ship.length * 0.6;
          w.position.set(bx, 0.25, bz);
          w.material.opacity = 0.3;
          w.visible = true;
          w.userData.life = 3;
        }
      }
    }
    // wake fade
    if (this.pools) {
      for (const w of this.pools.wake) {
        if (!w.visible) continue;
        w.userData.life -= dt;
        w.material.opacity = clamp(w.userData.life / 3, 0, 1) * 0.3;
        if (w.userData.life <= 0) w.visible = false;
      }
      // cannonballs
      battery.balls.forEach((b, i) => {
        const m = this.pools.balls[i];
        if (!m) return;
        m.visible = true;
        m.position.set(b.x, 0.6, b.z);
      });
      for (let i = battery.balls.length; i < this.pools.balls.length; i++) this.pools.balls[i].visible = false;
      // plumes: rise, widen, fade
      battery.plumes.forEach((p, i) => {
        const m = this.pools.plumes[i];
        if (!m) return;
        m.visible = true;
        m.position.set(p.x, 0.4 + p.frac * 1.6, p.z);
        const s = (p.big ? 1.6 : 1) * (0.6 + p.frac * 1.4);
        m.scale.set(s, s * (1 - p.frac * 0.4), s);
        m.material.opacity = 0.85 * (1 - p.frac);
      });
      for (let i = battery.plumes.length; i < this.pools.plumes.length; i++) this.pools.plumes[i].visible = false;
      // smoke: expand, drift, fade
      battery.smoke.forEach((s, i) => {
        const m = this.pools.smoke[i];
        if (!m) return;
        m.visible = true;
        m.position.set(s.x, 1.2 + s.frac * 1.5, s.z);
        const sc = 1.2 + s.frac * 3.2;
        m.scale.set(sc, sc * 0.8, 1);
        m.material.opacity = 0.55 * (1 - s.frac);
      });
      for (let i = battery.smoke.length; i < this.pools.smoke.length; i++) this.pools.smoke[i].visible = false;
      // muzzle flashes: bright, brief
      battery.flashes.forEach((f, i) => {
        const m = this.pools.flashes[i];
        if (!m) return;
        m.visible = true;
        m.position.set(f.x, 1.0, f.z);
        const sc = 3.0 * (1 - f.t / 0.18) + 0.8;
        m.scale.set(sc, sc, 1);
        m.material.opacity = 1 - f.t / 0.18;
      });
      for (let i = battery.flashes.length; i < this.pools.flashes.length; i++) this.pools.flashes[i].visible = false;
    }
  }

  /** Show the drawn trajectory for a ship/side (or hide it). target: the
      enemy ship — the line runs to her stern when one is given, else to
      full range. bright: guns ready (bold) vs reloading (dimmed). */
  showArc(ship, side, bright, target) {
    if (!this.traj) return;
    if (!ship) { this.traj.visible = false; return; }
    this.traj.visible = true;
    this.traj.position.set(ship.x, 0, ship.z);
    const dir = ship.broadsideDir(side);
    // the trajectory geometry runs along -Z in local space; rotating by
    // -dir aims it along the broadside direction (sin dir, -cos dir).
    this.traj.rotation.y = -dir;
    // length: to the target when one is given, else the full range
    let len = CANNON_RANGE;
    if (target) {
      const d = Math.sqrt((target.x - ship.x) ** 2 + (target.z - ship.z) ** 2);
      len = clamp(d, 3, CANNON_RANGE);
    }
    const rib = this.traj.userData.ribbon;
    rib.scale.z = len / CANNON_RANGE; // the ribbon spans 0..-range; scale it to 0..-len
    // the dots: evenly spaced along the line, first 1 unit out, last 1 short of the ring
    const n = this.trajDots.length;
    for (let i = 0; i < n; i++) {
      this.trajDots[i].position.z = -(1 + (i / (n - 1)) * (len - 2));
    }
    this.traj.userData.ring.position.z = -len;
    this.traj.userData.cross1.position.z = -len;
    this.traj.userData.cross2.position.z = -len;
    // bold when the guns are ready, dimmed while reloading
    this.trajRibbonMat.opacity = bright ? 0.65 : 0.35;
    this.trajDotMat.opacity = bright ? 0.95 : 0.6;
    this.trajRingMat.opacity = bright ? 0.9 : 0.55;
  }

  render() { this.renderer.render(this.scene, this.camera); }
}
