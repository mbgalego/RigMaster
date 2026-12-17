#!/usr/bin/env node
/**
 * enrich-rigworld.mjs — Mapa Rico (rigworld v22)
 * ---------------------------------------------------------------------------
 * Acrescenta ao `src/world/rigworld.json`, de forma determinística e
 * idempotente (remove primeiro tudo o que tenha prefixo `rd_mr_`/`wo_mr_`):
 *
 *  - 18 povoações novas (6 mini-cidades + 12 aldeias) encostadas às estradas
 *    existentes, com ruas paralelas/transversais curvas, casas, igreja,
 *    escola, câmara, supermercado, restaurante, candeeiros, passadeiras,
 *    árvores e praças — para preencher as zonas vazias dos loops gigantes.
 *  - Serviços de emergência espalhados pelo mapa: hospitais, polícia (PSP)
 *    e bombeiros nas povoações (antes havia só 2 de cada, na ilha inicial).
 *  - 3 autoestradas 2x2 (`lanesPerDir: 2`, largura 240, guardas metálicas):
 *    A1 Central (ilha → pedreira → planalto → cabo leste), A2 Norte-Sul
 *    (floresta → pedreira → deserto) e A3 Ártica. O continente leste fica
 *    SEM autoestradas de propósito (povoações de passagem obrigatória).
 *  - Viadutos frequentes (`layer: 1`): troços elevados das autoestradas e
 *    de algumas ligações, com rampas automáticas nas pontas.
 *  - Ligações curvas novas entre povoações/estradas (sem retas longas).
 *  - Sinais de trânsito no sítio certo: STOP/cedência nos cruzamentos
 *    secundários, limite 30 + peões à entrada das povoações, limite 80 nas
 *    ligações, limite 120 + via com prioridade nas autoestradas, curva
 *    perigosa antes das curvas apertadas e estacionamento junto a serviços.
 *    Cada sinal leva `params.approachAngle` (sentido de marcha que governa)
 *    e fica na berma direita desse sentido, como o TrafficMath espera.
 *
 * Uso:  node scripts/enrich-rigworld.mjs
 * Não apaga nem altera estradas/objetos existentes; só acrescenta.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const worldPath = path.join(root, 'src/world/rigworld.json');
const world = JSON.parse(fs.readFileSync(worldPath, 'utf8'));

// Idempotência: retirar a geração anterior do Mapa Rico.
world.roads = world.roads.filter((r) => !String(r.id).startsWith('rd_mr_'));
world.objects = world.objects.filter((o) => !String(o.id).startsWith('wo_mr_'));
world.version = 22;

const roads = world.roads;
const objects = world.objects;
const stats = { roads: 0, viaducts: 0, highways: 0, settlements: 0, buildings: 0, signs: 0, lamps: 0, crosswalks: 0, trees: 0, services: { hospital: 0, police_station: 0, fire_station: 0 } };

// RNG determinístico (mesma geração em qualquer máquina).
let seed = 20261217;
const rnd = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};
const pick = (arr) => arr[Math.floor(rnd() * arr.length) % arr.length];
const R = Math.round;

// ---------- geometria ----------
const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
function polylineLengths(pts) {
  const segs = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = dist(pts[i], pts[i + 1]);
    segs.push(l);
    total += l;
  }
  return { segs, total };
}
function pointAtS(pts, s) {
  const { segs, total } = polylineLengths(pts);
  let d = Math.max(0, Math.min(total, s));
  for (let i = 0; i < segs.length; i++) {
    if (d <= segs[i] || i === segs.length - 1) {
      const a = pts[i], b = pts[i + 1];
      const t = segs[i] ? d / segs[i] : 0;
      const tx = segs[i] ? (b.x - a.x) / segs[i] : 1;
      const ty = segs[i] ? (b.y - a.y) / segs[i] : 0;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, tx, ty, w: (a.w ?? 128) + ((b.w ?? 128) - (a.w ?? 128)) * t };
    }
    d -= segs[i];
  }
  const p = pts[pts.length - 1];
  return { x: p.x, y: p.y, tx: 1, ty: 0, w: p.w ?? 128 };
}
function roadById(id) {
  const r = roads.find((x) => x.id === id);
  if (!r) throw new Error(`estrada não encontrada: ${id}`);
  return r;
}
function pointOnRoad(id, frac) {
  const r = roadById(id);
  const { total } = polylineLengths(r.points);
  return { ...pointAtS(r.points, frac * total), road: r, total };
}
function subPolyline(pts, s0, s1, step = 420) {
  const tagged = [];
  const a = pointAtS(pts, s0);
  tagged.push([s0, { x: R(a.x), y: R(a.y), w: R(a.w) }]);
  // pontos de controlo originais dentro do intervalo
  let acc = 0;
  const { segs } = polylineLengths(pts);
  for (let i = 0; i < segs.length; i++) {
    acc += segs[i];
    if (acc > s0 + 240 && acc < s1 - 240) tagged.push([acc, { x: pts[i + 1].x, y: pts[i + 1].y, w: pts[i + 1].w ?? 128 }]);
  }
  for (let s = s0 + step; s < s1 - 240; s += step) {
    const p = pointAtS(pts, s);
    tagged.push([s, { x: R(p.x), y: R(p.y), w: R(p.w) }]);
  }
  const b = pointAtS(pts, s1);
  tagged.push([s1, { x: R(b.x), y: R(b.y), w: R(b.w) }]);
  tagged.sort((p, q) => p[0] - q[0]);
  const out = [];
  for (const [, p] of tagged) {
    if (!out.length || dist(p, out[out.length - 1]) > 300) out.push(p);
  }
  const last = tagged[tagged.length - 1][1];
  if (dist(last, out[out.length - 1]) > 90) out.push(last);
  else out[out.length - 1] = last;
  return out;
}
function segDist(px, py, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const l2 = dx * dx + dy * dy || 1;
  let t = ((px - a.x) * dx + (py - a.y) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t));
}
function clearOfRoads(x, y, clearance) {
  for (const r of roads) {
    const pts = r.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const halfW = Math.max(pts[i].w ?? 128, pts[i + 1].w ?? 128) / 2;
      if (segDist(x, y, pts[i], pts[i + 1]) < halfW + clearance) return false;
    }
    if (r.closed && pts.length > 2) {
      const halfW = Math.max(pts[0].w ?? 128, pts[pts.length - 1].w ?? 128) / 2;
      if (segDist(x, y, pts[pts.length - 1], pts[0]) < halfW + clearance) return false;
    }
  }
  return true;
}
function clearOfObjects(x, y, w, h, pad = 10) {
  for (const o of objects) {
    if (o.type === 'lamp' || o.type === 'sign' || o.type === 'traffic_light' || o.type === 'crosswalk') continue;
    if (Math.abs(o.x - x) < (o.w + w) / 2 + pad && Math.abs(o.y - y) < (o.h + h) / 2 + pad) return false;
  }
  return true;
}

// ---------- construtores ----------
let roadSeq = 0;
let objSeq = 0;
function addRoad(id, surface, points, opts = {}) {
  const road = { id, surface, closed: false, ...opts, points: points.map((p) => ({ x: R(p.x), y: R(p.y), w: R(p.w ?? 112) })) };
  roads.push(road);
  stats.roads++;
  if (opts.layer === 1) stats.viaducts++;
  return road;
}
function addObj(type, x, y, w, h, opts = {}) {
  const o = { id: `wo_mr_${++objSeq}`, type, x: R(x), y: R(y), angle: opts.angle ?? 0, w, h };
  if (opts.variant) o.variant = opts.variant;
  if (opts.params) o.params = opts.params;
  objects.push(o);
  return o;
}
/** Sinal na berma direita do sentido de marcha (tx,ty), como o TrafficMath espera. */
function addSign(x, y, tx, ty, variant, halfW = 64) {
  const rx = -ty, ry = tx; // berma direita (convenção do TrafficMath)
  const size = variant.startsWith('steep') ? 36 : variant.startsWith('danger') ? 28 : 22;
  addObj('sign', x + rx * (halfW + 20), y + ry * (halfW + 20), size, size, {
    variant,
    params: { approachAngle: Math.atan2(ty, tx) },
  });
  stats.signs++;
}
function addBuilding(x, y, variant, w, h, opts = {}) {
  const clearance = Math.max(w, h) * 0.31 + 24;
  if (!opts.force && (!clearOfRoads(x, y, clearance) || !clearOfObjects(x, y, w, h))) return null;
  const o = addObj('building', x, y, w, h, { variant, angle: opts.angle ?? 0, params: opts.params });
  stats.buildings++;
  if (stats.services[variant] !== undefined) stats.services[variant]++;
  return o;
}

/**
 * Estrada com troços elevados: parte a polilinha em segmentos de chão e
 * viadutos (layer 1) centrados nas coordenadas dadas. As pontas dos
 * viadutos coincidem com o chão, para as rampas ligarem nos dois sentidos.
 */
function addRoadWithViaducts(baseId, surface, points, opts, viaductCenters, viaductLen = 1040) {
  const { total } = polylineLengths(points);
  const spans = [];
  for (const c of viaductCenters) {
    // arco mais próximo do centro pedido
    let bestS = 0, bestD = Infinity;
    for (let s = 0; s <= total; s += 120) {
      const p = pointAtS(points, s);
      const d = Math.hypot(p.x - c[0], p.y - c[1]);
      if (d < bestD) { bestD = d; bestS = s; }
    }
    const s0 = Math.max(900, bestS - viaductLen / 2);
    const s1 = Math.min(total - 900, bestS + viaductLen / 2);
    if (s1 - s0 > 500) spans.push([s0, s1]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  let cursor = 0;
  let part = 0;
  for (const [s0, s1] of spans) {
    if (s0 - cursor > 260) addRoad(`${baseId}_${++part}`, surface, subPolyline(points, cursor, s0), opts);
    addRoad(`${baseId}_viaduto_${++part}`, surface, subPolyline(points, s0, s1, 260), { ...opts, layer: 1, guardrail: undefined });
    cursor = s1;
  }
  if (total - cursor > 260) addRoad(`${baseId}_${++part}`, surface, subPolyline(points, cursor, total), opts);
  return { total, spans };
}

// ===========================================================================
// 1) AUTOESTRADAS (2x2) — continente central e ártico; leste fica sem AE.
// ===========================================================================
const HW = { lanesPerDir: 2, guardrail: 'both' };
const hwPts = (arr, w = 240) => arr.map(([x, y], i) => ({ x, y, w: i === 0 || i === arr.length - 1 ? 150 : w }));

const a1 = hwPts([
  [12672, 5120], [17000, 5850], [23000, 5650], [30000, 6350], [37000, 6000],
  [44000, 6550], [50500, 6750], [57200, 6200], [63500, 1500], [70500, -500],
  [77500, 700], [84500, 300], [90500, 2300], [96000, 2000], [103500, 2750],
  [110500, 3350], [116500, 4500],
]);
addRoadWithViaducts('rd_mr_a1_central', 'asphalt', a1, HW,
  [[30000, 6350], [44000, 6550], [70500, -500], [84500, 300], [103500, 2750]]);
stats.highways++;

const a2 = hwPts([
  [48000, -13500], [53000, -11200], [56800, -6800], [59800, -1800], [61800, 3200],
  [64200, 8800], [67200, 15200], [70000, 21800], [72200, 28800], [73500, 35800], [74000, 44000],
]);
addRoadWithViaducts('rd_mr_a2_nortesul', 'asphalt', a2, HW,
  [[56800, -6800], [64200, 8800], [70000, 21800], [73500, 35800]]);
stats.highways++;

const a3 = hwPts([
  [74000, -43000], [79000, -44700], [84500, -43800], [90000, -44900], [95000, -43400], [99500, -41500],
]);
addRoadWithViaducts('rd_mr_a3_artica', 'snow', a3, HW, [[84500, -43800], [95000, -43400]]);
stats.highways++;

// Sinais das autoestradas: limite 120 + via com prioridade, nos dois sentidos.
for (const [pts, surface] of [[a1, 'asphalt'], [a2, 'asphalt'], [a3, 'snow']]) {
  const { total } = polylineLengths(pts);
  for (let s = 2600; s < total - 1600; s += 11000) {
    const p = pointAtS(pts, s);
    addSign(p.x, p.y, p.tx, p.ty, surface === 'snow' ? 'speed_80' : 'speed_120', 120);
    addSign(p.x, p.y, -p.tx, -p.ty, surface === 'snow' ? 'speed_80' : 'speed_120', 120);
    const q = pointAtS(pts, s + 900);
    addSign(q.x, q.y, q.tx, q.ty, 'priority_road', 120);
  }
}

const SETTLEMENTS = [
  // slug, nome, estrada-âncora, fração, tamanho, bioma, serviços/edifícios cívicos
  ['istmo', 'Vila do Istmo', 'rd_cont_mato_west', 0.35, 'mini', 'temperate', ['hospital', 'police_station', 'town_hall', 'supermarket', 'school', 'church', 'restaurant']],
  ['pinhal_alto', 'Aldeia do Pinhal Alto', 'rd_cont_floresta_west', 0.45, 'aldeia', 'temperate', ['fire_station', 'church', 'convenience_store']],
  ['tres_estradas', 'Aldeia das Três Estradas', 'rd_cont_mato_central_east', 0.22, 'aldeia', 'temperate', ['police_station', 'restaurant', 'garage']],
  ['planalto', 'Vila do Planalto', 'rd_cont_mato_central_east', 0.65, 'mini', 'temperate', ['hospital', 'fire_station', 'police_station', 'town_hall', 'supermarket', 'school']],
  ['cabo_leste', 'Vila do Cabo Leste', 'rd_cont_mato_east_cape', 0.5, 'mini', 'temperate', ['police_station', 'fire_station', 'supermarket', 'church', 'esplanade']],
  ['floresta_sul', 'Aldeia da Floresta Sul', 'rd_cont_mato_south_loop', 0.4, 'aldeia', 'temperate', ['fire_station', 'church', 'convenience_store']],
  ['istmo_sul', 'Aldeia do Istmo Sul', 'rd_cont_isthmus_south', 0.4, 'aldeia', 'temperate', ['police_station', 'restaurant']],
  ['pedreira_oeste', 'Aldeia da Pedreira Oeste', 'rd_cont_floresta_quarry', 0.5, 'aldeia', 'temperate', ['fire_station', 'garage', 'convenience_store']],
  ['passo_artico', 'Aldeia do Passo Ártico', 'rd_cont_arctic_pass_west', 0.55, 'aldeia', 'snow', ['police_station', 'convenience_store']],
  ['lago_gelado', 'Aldeia do Lago Gelado', 'rd_cont_arctic_main', 0.5, 'aldeia', 'snow', ['hospital', 'fire_station', 'church']],
  ['oasis_norte', 'Vila do Oásis Norte', 'rd_cont_planalto_desert', 0.55, 'mini', 'desert', ['hospital', 'police_station', 'supermarket', 'town_hall', 'restaurant']],
  ['dunas', 'Aldeia das Dunas', 'rd_cont_desert_canyon_w', 0.5, 'aldeia', 'desert', ['fire_station', 'convenience_store']],
  ['enseada', 'Vila da Enseada', 'rd_east_serraleste_to_eastcove', 0.55, 'mini', 'temperate', ['hospital', 'fire_station', 'supermarket', 'church', 'esplanade']],
  ['rio_sul', 'Aldeia do Rio Sul', 'rd_east_ribeira_to_pocos', 0.5, 'aldeia', 'temperate', ['police_station', 'church', 'convenience_store']],
  ['petroleo_sul', 'Aldeia do Petróleo Sul', 'rd_east_oilfield_to_serraleste', 0.45, 'aldeia', 'temperate', ['fire_station', 'garage', 'restaurant']],
  ['lagoa', 'Vila da Lagoa', 'rd_savanna_rancho_to_reserva', 0.45, 'mini', 'savanna', ['police_station', 'fire_station', 'supermarket', 'school', 'church']],
  ['safari', 'Aldeia do Safari', 'rd_savanna_safari_east', 0.5, 'aldeia', 'savanna', ['police_station', 'esplanade', 'convenience_store']],
  ['cordilheira', 'Aldeia da Cordilheira', 'rd_north_serpentine_ascent', 0.5, 'aldeia', 'snow', ['fire_station', 'church', 'convenience_store']],
];

const settlementCenters = {};
for (const [slug, name, roadId, frac] of SETTLEMENTS) {
  const c = pointOnRoad(roadId, frac);
  settlementCenters[slug] = { x: c.x, y: c.y, name };
}

// ===========================================================================
// 2) LIGAÇÕES CURVAS — preencher vazios e ligar povoações entre si.
//    Pontos intermédios deslocados em S: nada de retas longas e chatas.
// ===========================================================================
function curvedLink(id, from, to, surface = 'asphalt', width = 112, bend = 0.16, viaductAt = null) {
  const a = typeof from === 'string' ? settlementCenters[from] : from;
  const b = typeof to === 'string' ? settlementCenters[to] : to;
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const px = -dy / len, py = dx / len;
  const pts = [{ x: a.x, y: a.y, w: width }];
  const n = Math.max(3, Math.round(len / 5200));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const off = Math.sin(t * Math.PI) * len * bend + Math.sin(t * Math.PI * 2) * len * bend * 0.18;
    pts.push({ x: a.x + dx * t + px * off, y: a.y + dy * t + py * off, w: width });
  }
  pts.push({ x: b.x, y: b.y, w: width });
  if (viaductAt) addRoadWithViaducts(id, surface, pts, { guardrail: 'curves' }, [viaductAt], 980);
  else addRoad(id, surface, pts, { guardrail: 'curves' });
  // Sinais: limite 80 à saída, cedência na chegada, curva perigosa a meio.
  const p0 = pointAtS(pts, 700);
  addSign(p0.x, p0.y, p0.tx, p0.ty, 'speed_80', width / 2);
  const p1 = pointAtS(pts, len - 700);
  addSign(p1.x, p1.y, -p1.tx, -p1.ty, 'speed_80', width / 2);
  const pm = pointAtS(pts, len * 0.38);
  addSign(pm.x, pm.y, pm.tx, pm.ty, 'danger_curve', width / 2);
  const pm2 = pointAtS(pts, len * 0.62);
  addSign(pm2.x, pm2.y, -pm2.tx, -pm2.ty, 'danger_curve', width / 2);
  const pe = pointAtS(pts, len - 240);
  addSign(pe.x, pe.y, pe.tx, pe.ty, 'yield', width / 2);
  const ps = pointAtS(pts, 240);
  addSign(ps.x, ps.y, -ps.tx, -ps.ty, 'yield', width / 2);
  return pts;
}

curvedLink('rd_mr_lig_pinhal_istmo', 'pinhal_alto', 'istmo');
curvedLink('rd_mr_lig_istmosul_floresta', 'istmo_sul', 'floresta_sul', 'asphalt', 112, -0.05);
curvedLink('rd_mr_lig_tres_floresta', 'tres_estradas', 'floresta_sul', 'asphalt', 112, 0.14, [66500, 9000]);
curvedLink('rd_mr_lig_planalto_oasis', 'planalto', 'oasis_norte');
curvedLink('rd_mr_lig_dunas_oasis', 'dunas', 'oasis_norte', 'asphalt', 108, 0.18);
curvedLink('rd_mr_lig_pedreira_tres', 'pedreira_oeste', 'tres_estradas');
curvedLink('rd_mr_lig_passo_lago', 'passo_artico', 'lago_gelado', 'snow', 112, 0.15);
curvedLink('rd_mr_lig_enseada_petroleo', 'enseada', 'petroleo_sul', 'asphalt', 112, -0.09);
curvedLink('rd_mr_lig_rio_petroleo', 'rio_sul', 'petroleo_sul', 'asphalt', 112, 0.13);
curvedLink('rd_mr_lig_lagoa_safari', 'lagoa', 'safari', 'asphalt', 108, 0.16, [206000, -83000]);
curvedLink('rd_mr_lig_cabo_planalto', 'cabo_leste', 'planalto', 'asphalt', 112, 0.12);
// Acessos curtos das povoações às autoestradas (nós de ligação).
curvedLink('rd_mr_no_istmo_a1', 'istmo', { x: 26800, y: 6080 }, 'asphalt', 120, 0.1);
curvedLink('rd_mr_no_planalto_a1', 'planalto', { x: 81200, y: 520 }, 'asphalt', 120, 0.1);
curvedLink('rd_mr_no_tres_a2', 'tres_estradas', { x: 61800, y: 3200 }, 'asphalt', 120, 0.1);
curvedLink('rd_mr_no_oasis_a2', 'oasis_norte', { x: 72900, y: 31800 }, 'asphalt', 120, 0.1);
curvedLink('rd_mr_no_lago_a3', 'lago_gelado', { x: 90000, y: -44900 }, 'snow', 120, 0.1);

// ===========================================================================
// 3) POVOAÇÕES — aldeias e mini-cidades junto às estradas existentes.
//    A estrada existente é a rua principal; acrescentamos ruas paralelas e
//    transversais curvas e edifícios nos quarteirões entre elas.
// ===========================================================================
const HOUSE = {
  temperate: [['house_traditional', 150, 110], ['house_terracotta', 150, 110], ['gabled', 180, 130], ['villa_classic', 210, 145], ['villa_modern', 200, 162], ['house_townhouse', 240, 124], ['house_duplex', 200, 150]],
  mini: [['apartment_2f', 240, 200], ['apartment_4f', 324, 220], ['apartment_modern', 320, 184], ['house_townhouse', 240, 124], ['villa_classic', 210, 145], ['gabled', 180, 130]],
  snow: [['arctic_outpost', 320, 240], ['gabled', 180, 130], ['house_traditional', 150, 110], ['shed', 240, 160]],
  desert: [['desert_outpost', 320, 240], ['house_terracotta', 150, 110], ['gabled', 180, 130], ['villa_modern', 200, 162]],
  savanna: [['farmhouse', 300, 218], ['house_traditional', 150, 110], ['gabled', 180, 130], ['house_terracotta', 150, 110]],
};
const SERVICE_SPEC = {
  hospital: [360, 278],
  police_station: [270, 190],
  fire_station: [330, 180],
  church: [220, 170],
  school: [320, 185],
  town_hall: [250, 210],
  supermarket: [360, 170],
  restaurant: [260, 150],
  convenience_store: [240, 136],
  garage: [320, 220],
  esplanade: [230, 180],
};

for (const [slug, name, roadId, frac, size, biome, civics] of SETTLEMENTS) {
  const c = pointOnRoad(roadId, frac);
  const ux = c.tx, uy = c.ty;          // ao longo da rua principal
  const vx = -uy, vy = ux;             // perpendicular
  const L = (u, v) => ({ x: c.x + ux * u + vx * v, y: c.y + uy * u + vy * v });
  const half = size === 'mini' ? 1700 : 1150;
  const crosses = size === 'mini' ? [-1400, 0, 1400] : [-900, 0, 900];
  const crossHalf = size === 'mini' ? 1420 : 1120;
  const streetSurface = biome === 'snow' ? 'snow' : biome === 'desert' ? 'cobble' : 'cobble';

  // Ruas paralelas (curvas suaves) e transversais.
  const parallels = size === 'mini' ? [-1120, -560, 560, 1120] : [-560, 560];
  for (const vOff of parallels) {
    const pts = [];
    for (let u = -half; u <= half; u += half / 3) {
      const p = L(u, vOff + Math.sin(u / 700) * 55);
      pts.push({ ...p, w: 96 });
    }
    addRoad(`rd_mr_${slug}_par_${vOff > 0 ? 's' : 'n'}${Math.abs(vOff)}`, streetSurface, pts, {});
  }
  for (const uOff of crosses) {
    const pts = [L(uOff - 60, -crossHalf), L(uOff + 70, -crossHalf / 2), L(uOff - 40, crossHalf / 2), L(uOff + 60, crossHalf)]
      .map((p) => ({ ...p, w: 96 }));
    addRoad(`rd_mr_${slug}_cross_${uOff}`, streetSurface, pts, {});
    // Cedência (mini-cidade: STOP) nas aproximações transversais à rua principal.
    for (const sgn of [1, -1]) {
      const p = L(uOff, sgn * 210);
      // sentido de marcha em direção à rua principal: -sgn * v
      addSign(p.x, p.y, -sgn * vx, -sgn * vy, size === 'mini' && uOff === 0 ? 'stop' : 'yield', 48);
    }
  }

  // Quarteirões: edifícios cívicos primeiro (slots nobres a norte da rua
  // principal, frente para sul), depois casas a encher.
  const rows = size === 'mini' ? [-300, 300, -860, 860, -1420, 1420] : [-300, 300, -860, 860];
  const slots = [];
  const bounds = [-half - 320, ...crosses, half + 320];
  for (const v of rows) {
    for (let bi = 0; bi < bounds.length - 1; bi++) {
      for (let u = bounds[bi] + 250; u < bounds[bi + 1] - 210; u += 302) {
        if (Math.abs(u) > half) continue;
        slots.push([u + (rnd() - 0.5) * 50, v + (rnd() - 0.5) * 36]);
      }
    }
  }
  // Slots cívicos: perto do centro, linha norte (v=-300) primeiro.
  const civicSlots = [...slots].sort((a, b) =>
    (a[1] < 0 ? 0 : 10000) + Math.abs(a[0]) + Math.abs(a[1]) * 0.4 -
    ((b[1] < 0 ? 0 : 10000) + Math.abs(b[0]) + Math.abs(b[1]) * 0.4));
  const used = new Set();
  for (const variant of civics) {
    const [w, h] = SERVICE_SPEC[variant];
    let placed = false;
    for (const [u, v] of civicSlots) {
      const key = `${R(u)},${R(v)}`;
      if (used.has(key)) continue;
      const p = L(u, v - (h > 200 ? 40 : 0));
      if (addBuilding(p.x, p.y, variant, w, h)) {
        used.add(key);
        placed = true;
        // Estacionamento junto a serviços de emergência e supermercado.
        if (['hospital', 'police_station', 'fire_station', 'supermarket'].includes(variant)) {
          const sp = L(u + w / 2 + 90, v + 210);
          addSign(sp.x, sp.y, ux, uy, 'parking', 48);
        }
        break;
      }
    }
    if (!placed) console.warn(`  ! ${name}: não coube ${variant}`);
  }
  const palette = size === 'mini' && biome === 'temperate' ? HOUSE.mini : HOUSE[biome];
  for (const [u, v] of slots) {
    const key = `${R(u)},${R(v)}`;
    if (used.has(key)) continue;
    if (rnd() < 0.07) continue; // respiros: jardins/árvores em vez de casa
    const [variant, w, h] = pick(palette);
    const p = L(u, v);
    addBuilding(p.x, p.y, variant, w, h);
  }

  // Praça central: fonte + bancos + árvores num quarteirão junto ao centro.
  const plaza = L(430, -300);
  if (clearOfObjects(plaza.x, plaza.y, 180, 180) && clearOfRoads(plaza.x, plaza.y, 110)) {
    addObj('garden_fountain', plaza.x, plaza.y, 112, 112, { variant: 'round' });
    addObj('garden_bench', plaza.x - 110, plaza.y + 40, 54, 20, { variant: 'wood' });
    addObj('garden_bench', plaza.x + 110, plaza.y + 40, 54, 20, { variant: 'stone' });
  }
  // Árvores nos respiros e ao longo das ruas (longe da faixa de rodagem).
  const treeVariant = biome === 'snow' ? 'snow' : biome === 'desert' || biome === 'savanna' ? 'oasis_palms' : pick(['oak', 'jacaranda', 'cherry']);
  for (let i = 0; i < (size === 'mini' ? 16 : 10); i++) {
    const u = (rnd() * 2 - 1) * half;
    const v = pick([-430, 430, -720, 720]) + (rnd() - 0.5) * 80;
    const p = L(u, v);
    if (!clearOfRoads(p.x, p.y, 95) || !clearOfObjects(p.x, p.y, 120, 120, 10)) continue;
    if (biome === 'snow') addObj('pine_tree', p.x, p.y, 78, 78, { variant: 'snow' });
    else addObj('garden_tree', p.x, p.y, 132, 132, { variant: treeVariant });
    stats.trees++;
  }
  // Candeeiros ao longo da rua principal e das paralelas.
  for (const vOff of [0, ...parallels.filter((v) => Math.abs(v) === 560)]) {
    for (let u = -half; u <= half; u += 640) {
      const side = Math.round(u / 640) % 2 === 0 ? 1 : -1;
      const p = L(u, vOff + side * 82);
      addObj('lamp', p.x, p.y, 18, 18, { variant: biome === 'savanna' || biome === 'desert' ? 'solar' : 'street' });
      stats.lamps++;
    }
  }
  // Passadeiras + sinal de peões no cruzamento central.
  const cwAngle = R((Math.atan2(uy, ux) * 180) / Math.PI);
  for (const sgn of [1, -1]) {
    const p = L(sgn * 120, 0);
    addObj('crosswalk', p.x, p.y, 36, 120, { angle: cwAngle });
    stats.crosswalks++;
    const q = L(0, sgn * 120);
    addObj('crosswalk', q.x, q.y, 36, 108, { angle: cwAngle + 90 });
    stats.crosswalks++;
  }
  addSign(...(() => { const p = L(-330, 0); return [p.x, p.y, ux, uy]; })(), 'pedestrian', 64);
  addSign(...(() => { const p = L(330, 0); return [p.x, p.y, -ux, -uy]; })(), 'pedestrian', 64);
  // Limite 30 à entrada da povoação, nos dois sentidos da estrada principal.
  const entry = half + 420;
  const e1 = L(-entry, 0);
  addSign(e1.x, e1.y, ux, uy, 'speed_30', (c.w ?? 112) / 2);
  const e2 = L(entry, 0);
  addSign(e2.x, e2.y, -ux, -uy, 'speed_30', (c.w ?? 112) / 2);
  // Semáforos no cruzamento central das mini-cidades.
  if (size === 'mini') {
    const dirs = [
      { d: 'n', a: 0, dx: 82, dy: 120 }, { d: 's', a: 180, dx: -82, dy: -120 },
      { d: 'e', a: 90, dx: -120, dy: 82 }, { d: 'w', a: -90, dx: 120, dy: -82 },
    ];
    for (const { d, a, dx, dy } of dirs) {
      // dx ao longo de u, dy ao longo de v (aproximação cardinal do padrão existente)
      const p = L(dx, dy);
      addObj('traffic_light', p.x, p.y, 22, 22, { angle: a, params: { dir: d, group: d === 'n' || d === 's' ? 0 : 1 } });
    }
  }
  stats.settlements++;
  console.log(`  ${name} (${size}) em (${R(c.x)},${R(c.y)})`);
}

// ===========================================================================
// 4) SINAIS EXTRA nas estradas existentes: curva perigosa nos pontos de
//    maior mudança de direção dos loops longos + limite 80 periódico.
// ===========================================================================
for (const r of roads.filter((x) => !x.id.startsWith('rd_mr_') && (x.layer ?? 0) === 0)) {
  const { total } = polylineLengths(r.points);
  if (total < 16000) continue;
  for (let s = 11000; s < total - 4000; s += 23000) {
    const p = pointAtS(r.points, s);
    addSign(p.x, p.y, p.tx, p.ty, r.surface === 'snow' || r.surface === 'desert_sand' ? 'danger_curve' : 'speed_80', (p.w ?? 112) / 2);
    const q = pointAtS(r.points, s + 700);
    addSign(q.x, q.y, -q.tx, -q.ty, 'danger_curve', (q.w ?? 112) / 2);
  }
}

fs.writeFileSync(worldPath, JSON.stringify(world, null, 2) + '\n');
console.log('\nMapa Rico gerado:');
console.log(`  povoações: ${stats.settlements} | edifícios novos: ${stats.buildings}`);
console.log(`  serviços novos: hospital=${stats.services.hospital} polícia=${stats.services.police_station} bombeiros=${stats.services.fire_station}`);
console.log(`  estradas novas: ${stats.roads} (autoestradas=${stats.highways}, viadutos=${stats.viaducts})`);
console.log(`  sinais: ${stats.signs} | candeeiros: ${stats.lamps} | passadeiras: ${stats.crosswalks} | árvores: ${stats.trees}`);
console.log(`  total no mundo: ${roads.length} estradas, ${objects.length} objetos, versão ${world.version}`);
