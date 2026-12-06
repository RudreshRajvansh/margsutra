// 3-D corridor: the KMZ centre line as a road ribbon coloured by typical cross-section (TCS), kilometre posts,
// structures beside the road and one beacon per observation (or group of nearby observations).
// Plain three.js: a ribbon builder, 150 m pin clustering and chainage posts.
import * as THREE from "three";
import { OrbitControls } from "/static/vendor/three/OrbitControls.js";

const CLUSTER_M = 150;
const SEV_RANK = { Critical: 0, Major: 1, Minor: 2, Advisory: 3 };
const TCS_COLOURS = ["#3d4348", "#4a5157", "#353b40", "#565d63", "#2f3439", "#60676d"];

const TILE_URL = {
  satellite: { url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`,
               attribution: "Imagery © Esri, Maxar, Earthstar Geographics", budget: 220 },
  street: { url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`, attribution: "© OpenStreetMap contributors", budget: 60 },
};
const lon2x = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const lat2y = (lat, z) => ((1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z;
const x2lon = (x, z) => (x / 2 ** z) * 360 - 180;
const y2lat = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;

// fetch the tiles around the road at the sharpest zoom the tile budget and the GPU allow, and stitch them into one
// texture whose rows are linear in latitude (as the plan coordinates are), so the road sits on its own image
async function stitch(kind, st, maxTex) {
  const src = TILE_URL[kind], pad = 0.012;
  const lons = st.map((s) => s.lon), lats = st.map((s) => s.lat);
  const box = [Math.min(...lons) - pad, Math.max(...lons) + pad, Math.min(...lats) - pad, Math.max(...lats) + pad];
  let z = 16, x0, x1, y0, y1;
  for (; z > 9; z--) {
    [x0, x1] = [Math.floor(lon2x(box[0], z)), Math.floor(lon2x(box[1], z))];
    [y0, y1] = [Math.floor(lat2y(box[3], z)), Math.floor(lat2y(box[2], z))];
    const nx = x1 - x0 + 1, ny = y1 - y0 + 1;
    if (nx * ny <= src.budget && nx * 256 <= Math.min(maxTex, 8192) && ny * 256 <= Math.min(maxTex, 8192)) break;
  }
  const lonMin = x2lon(x0, z), lonMax = x2lon(x1 + 1, z), latMax = y2lat(y0, z), latMin = y2lat(y1 + 1, z);
  const W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256;
  const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");
  const jobs = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) jobs.push([x, y]);
  let failed = 0;
  const load = ([x, y]) => new Promise((done) => {
    const img = new Image(); img.crossOrigin = "anonymous";
    img.onload = () => {
      const top = ((latMax - y2lat(y, z)) / (latMax - latMin)) * H, bottom = ((latMax - y2lat(y + 1, z)) / (latMax - latMin)) * H;
      ctx.drawImage(img, (x - x0) * 256, top, 256, bottom - top); done();
    };
    img.onerror = () => { failed++; done(); };
    img.src = src.url(z, x, y);
  });
  for (let i = 0; i < jobs.length; i += 8) await Promise.all(jobs.slice(i, i + 8).map(load));
  if (failed === jobs.length) throw new Error("no_tiles");
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 8;
  return { texture, lonMin, lonMax, latMin, latMax, zoom: z, tiles: jobs.length, failed };
}

// centre line to scene units: plan x east, y north -> scene x, -z; the whole road fits about 200 units
function transform(st) {
  const xs = st.map((s) => s.x), ys = st.map((s) => s.y);
  const midX = (Math.min(...xs) + Math.max(...xs)) / 2, midY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) || 1;
  const k = 200 / span;
  return { k, to: (x, y, h = 0) => new THREE.Vector3((x - midX) * k, h, -(y - midY) * k) };
}

// plan point at a chainage, interpolated between the 100 m stations
function locate(st, ch) {
  if (ch == null || ch < st[0].ch - 50 || ch > st[st.length - 1].ch + 50) return null;
  let i = st.findIndex((s) => s.ch >= ch); if (i <= 0) i = i === 0 ? 1 : st.length - 1;
  const a = st[i - 1], b = st[i], t = b.ch === a.ch ? 0 : Math.max(0, Math.min(1, (ch - a.ch) / (b.ch - a.ch)));
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

// stations between two chainages (with the interpolated ends), as scene points
function stretch(st, tf, from, to) {
  const lo = Math.max(Math.min(from, to), st[0].ch), hi = Math.min(Math.max(from, to), st[st.length - 1].ch);
  if (hi - lo < 1) return [];
  const pts = [locate(st, lo), ...st.filter((s) => s.ch > lo && s.ch < hi), locate(st, hi)];
  return pts.map((p) => tf.to(p.x, p.y));
}

// road surface with bevelled shoulders (an extruded ribbon)
function ribbon(pts, half, thick, lift) {
  if (pts.length < 2) return null;
  const L = [], R = [], Lb = [], Rb = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b.x - a.x, dz = b.z - a.z; const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
    const nx = -dz, nz = dx, y = p.y + lift;
    L.push([p.x + nx * half, y, p.z + nz * half]); R.push([p.x - nx * half, y, p.z - nz * half]);
    Lb.push([p.x + nx * half * 1.12, y - thick, p.z + nz * half * 1.12]); Rb.push([p.x - nx * half * 1.12, y - thick, p.z - nz * half * 1.12]);
  });
  const pos = [], tri = (a, b, c) => pos.push(...a, ...b, ...c);
  for (let i = 0; i < pts.length - 1; i++) {
    tri(L[i], R[i + 1], R[i]); tri(L[i], L[i + 1], R[i + 1]);  // top faces up
    tri(Lb[i], L[i], L[i + 1]); tri(Lb[i], L[i + 1], Lb[i + 1]);
    tri(R[i], Rb[i], Rb[i + 1]); tri(R[i], Rb[i + 1], R[i + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return g;
}

function label(text, { bg = "#1d6b42", fg = "#fff", size = 40 } = {}) {
  const c = document.createElement("canvas"), x = c.getContext("2d");
  x.font = `600 ${size}px Bahnschrift, "Segoe UI", sans-serif`;
  const w = Math.ceil(x.measureText(text).width) + size;
  c.width = w; c.height = size * 1.6;
  x.font = `600 ${size}px Bahnschrift, "Segoe UI", sans-serif`;
  x.fillStyle = bg; x.beginPath(); x.roundRect(0, 0, w, c.height, 8); x.fill();
  x.fillStyle = fg; x.textBaseline = "middle"; x.fillText(text, size / 2, c.height / 2 + 1);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  s.scale.set((w / c.height) * 1.6, 1.6, 1); s.renderOrder = 5;
  return s;
}

// observations within 150 m of each other share one beacon, coloured by the most severe
function clusters(items, st) {
  const out = [];
  for (const f of [...items].sort((a, b) => a.chainage - b.chainage)) {
    const c = out.find((g) => Math.abs(g.ch - f.chainage) <= CLUSTER_M);
    c ? c.fs.push(f) : out.push({ ch: f.chainage, fs: [f] });
  }
  for (const c of out) {
    c.fs.sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity] || a.chainage - b.chainage);
    c.ch = c.fs.reduce((s, f) => s + f.chainage, 0) / c.fs.length;
    c.at = locate(st, c.ch);
  }
  return out.filter((c) => c.at);
}

export function mount(el, data, findings, { colours, onPick, describe }) {
  const st = data.stations, tf = transform(st);
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch { return null; }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  el.append(renderer.domElement);
  const attrib = Object.assign(document.createElement("span"), { className: "map3d-attribution" }); el.append(attrib);
  const scene = new THREE.Scene(), bg = new THREE.Color(colours.ground);
  scene.background = bg; scene.fog = new THREE.Fog(bg, 260, 520);
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2000);
  camera.position.set(0, 112, 132);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.47; controls.minDistance = 4; controls.maxDistance = 500;

  scene.add(new THREE.HemisphereLight(0xffffff, 0x445544, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(80, 160, 60); scene.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.MeshLambertMaterial({ color: colours.field }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.4; scene.add(ground);
  const grid = new THREE.GridHelper(1200, 120, colours.grid, colours.grid); grid.position.y = -0.38;
  grid.material.transparent = true; grid.material.opacity = 0.35; scene.add(grid);

  // road: one ribbon per TCS stretch (alternating greys show where the cross-section changes), the rest plain
  const HALF = 0.9, road = new THREE.Group(); scene.add(road);
  const tcsType = new Map(); let covered = [];
  for (const t of [...data.tcs].sort((a, b) => a.from - b.from)) {
    if (covered.some(([a, b]) => t.from < b && t.to > a)) continue;  // the same stretch listed twice
    covered.push([t.from, t.to]);
    if (!tcsType.has(t.tcs)) tcsType.set(t.tcs, TCS_COLOURS[tcsType.size % TCS_COLOURS.length]);
    const g = ribbon(stretch(st, tf, t.from, t.to), HALF, 0.25, 0);
    if (g) { const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: tcsType.get(t.tcs), side: THREE.DoubleSide })); m.userData.tcs = t; road.add(m); }
  }
  const base = ribbon(st.map((s) => tf.to(s.x, s.y)), HALF * 0.98, 0.24, -0.01);
  road.add(new THREE.Mesh(base, new THREE.MeshLambertMaterial({ color: "#3a3f44", side: THREE.DoubleSide })));
  const centre = new THREE.Line(new THREE.BufferGeometry().setFromPoints(st.map((s) => tf.to(s.x, s.y, 0.02))),
    new THREE.LineDashedMaterial({ color: 0xf2c200, dashSize: 0.6, gapSize: 0.6 }));
  centre.computeLineDistances(); road.add(centre);

  // kilometre posts every 5 km
  const posts = new THREE.Group(); scene.add(posts);
  for (const s of st.filter((s, i) => i === 0 || i === st.length - 1 || Math.round(s.ch) % 5000 === 0)) {
    const p = tf.to(s.x, s.y), g = new THREE.Group(), post = label(`km ${Math.floor(s.ch / 1000)}`, { bg: "#1d6b42" });
    g.position.set(p.x, 0, p.z); post.position.y = 3; g.add(post);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.2), new THREE.MeshBasicMaterial({ color: 0x1d6b42 }));
    stem.position.y = 1.1; g.add(stem); posts.add(g);
  }

  // lane edge lines a little inside the road edges
  for (const side of [1, -1]) {
    const pts = st.map((s, i) => {
      const a = st[Math.max(0, i - 1)], b = st[Math.min(st.length - 1, i + 1)];
      const p = tf.to(s.x, s.y, 0.015), d = tf.to(b.x, b.y).sub(tf.to(a.x, a.y)).normalize();
      return p.add(new THREE.Vector3(-d.z, 0, d.x).multiplyScalar(side * HALF * 0.86));
    });
    road.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xf4f4ef, transparent: true, opacity: 0.75 })));
  }

  // structures, each drawn as what it is and laid across the road at its chainage (sizes exaggerated, as the road is):
  // pipe culverts as round barrels, box culverts as boxes, bridges as decks over water, underpasses over a crossing road
  const structures = new THREE.Group(); scene.add(structures);
  const MAT = {
    concrete: new THREE.MeshLambertMaterial({ color: 0xa8a397 }), dark: new THREE.MeshLambertMaterial({ color: 0x2b2f33 }),
    water: new THREE.MeshLambertMaterial({ color: 0x3f7fb5, transparent: true, opacity: 0.85 }),
    crossing: new THREE.MeshLambertMaterial({ color: 0x5b6166 }), other: new THREE.MeshLambertMaterial({ color: colours.structure }),
    deck: new THREE.MeshLambertMaterial({ color: 0x8e9196 }),
  };
  // the road is drawn about 500 m wide so it reads from afar; structures sit under it and show at its edges, as on site
  const G = {
    pipe: new THREE.CylinderGeometry(0.09, 0.09, 2.5, 16).rotateX(Math.PI / 2), mouth: new THREE.CircleGeometry(0.065, 16),
    head: new THREE.BoxGeometry(0.34, 0.24, 0.05), box: new THREE.BoxGeometry(0.22, 0.2, 2.5), boxMouth: new THREE.PlaneGeometry(0.16, 0.13),
    rail: new THREE.BoxGeometry(1, 0.1, 0.05), block: new THREE.BoxGeometry(0.45, 0.45, 0.45),
    proxy: new THREE.BoxGeometry(0.5, 0.6, 2.6),  // invisible, so a thin pipe is easy to click
  };
  const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
  const across = (ch) => {  // unit vector across the road at a chainage, and the point on the centre line
    const a = locate(st, ch - 25) || locate(st, ch), b = locate(st, ch + 25) || locate(st, ch), at = locate(st, ch);
    const d = tf.to(b.x, b.y).sub(tf.to(a.x, a.y)); d.y = 0; d.normalize();
    return { at: tf.to(at.x, at.y), yaw: Math.atan2(d.x, d.z) + Math.PI / 2 };  // local z across the road
  };
  const mesh = (g, m, x, y, z) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); return o; };
  function model(kind) {
    const g = new THREE.Group(), major = /major/.test(kind);
    const rails = (len) => { for (const z of [-1.02, 1.02]) { const r = mesh(G.rail, MAT.concrete, 0, 0.07, z); r.scale.x = len; g.add(r); } };
    if (/pipe/.test(kind)) {
      g.add(mesh(G.pipe, MAT.concrete, 0, -0.3, 0));
      for (const z of [-1.22, 1.22]) {
        g.add(mesh(G.head, MAT.concrete, 0, -0.28, z));
        const m = mesh(G.mouth, MAT.dark, 0, -0.3, z + Math.sign(z) * 0.03); m.rotation.y = z > 0 ? 0 : Math.PI; g.add(m);
      }
    } else if (/culvert/.test(kind)) {
      g.add(mesh(G.box, MAT.concrete, 0, -0.3, 0));
      for (const z of [-1.255, 1.255]) { const m = mesh(G.boxMouth, MAT.dark, 0, -0.3, z); m.rotation.y = z > 0 ? 0 : Math.PI; g.add(m); }
    } else if (/bridge/.test(kind)) {
      const len = major ? 1.4 : 0.7, piers = major ? 4 : 2;
      g.add(mesh(new THREE.PlaneGeometry(len * 0.85, 3.6).rotateX(-Math.PI / 2), MAT.water, 0, -0.37, 0));
      rails(len);
      for (let i = 1; i < piers; i++) g.add(mesh(new THREE.BoxGeometry(0.06, 0.2, 1.7), MAT.concrete, -len / 2 + (i * len) / piers, -0.29, 0));
    } else if (/vup|pup|underpass|flyover|rob/.test(kind)) {
      const w = /pup/.test(kind) ? 0.2 : 0.36;
      g.add(mesh(new THREE.PlaneGeometry(w, 3.4).rotateX(-Math.PI / 2), MAT.crossing, 0, -0.37, 0));
      rails(w + 0.2);
      for (const x of [-(w / 2 + 0.05), w / 2 + 0.05]) g.add(mesh(new THREE.BoxGeometry(0.06, 0.22, 2.0), MAT.concrete, x, -0.28, 0));
    } else if (/junction/.test(kind)) {
      g.add(mesh(new THREE.PlaneGeometry(0.22, 3.0).rotateX(-Math.PI / 2), MAT.crossing, 0, -0.012, 0));
    } else {
      g.add(mesh(G.block, MAT.other, 0, 0.1, 1.4));
    }
    g.add(mesh(G.proxy, proxyMat, 0, -0.1, 0));
    return g;
  }
  for (const s of data.structures) {
    if (!locate(st, s.ch)) continue;
    const { at, yaw } = across(s.ch), m = model(s.kind);
    m.position.copy(at); m.rotation.y = yaw; m.userData.structure = s;
    m.traverse((o) => { o.userData.structure = s; });
    structures.add(m);
  }

  // curves: thin green arcs lifted off the road
  const curves = new THREE.Group(); curves.visible = false; scene.add(curves);
  for (const a of data.arcs) {
    const pts = stretch(st, tf, a.from, a.to).map((p) => p.setY(0.08));
    if (pts.length > 1) curves.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: colours.ok })));
  }

  // observation beacons
  const beacons = new THREE.Group(); scene.add(beacons);
  const pickables = [];
  function placeBeacons(list) {
    beacons.clear(); pickables.length = 0;
    clusters(list.filter((f) => f.chainage != null), st).forEach((c, i) => {
      const col = colours[c.fs[0].severity] || colours.Advisory, p = tf.to(c.at.x, c.at.y);
      const h = 4.2 + (i % 3) * 0.9 + (c.fs.length > 1 ? 1.2 : 0);
      const g = new THREE.Group(); g.position.set(p.x, 0, p.z); g.userData.cluster = c;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, h), new THREE.MeshBasicMaterial({ color: col }));
      stem.position.y = h / 2; g.add(stem);
      const head = new THREE.Mesh(new THREE.SphereGeometry(c.fs.length > 1 ? 1.0 : 0.75, 20, 14),
        new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: 0.35 }));
      head.position.y = h; head.userData.cluster = c; g.add(head); pickables.push(head);
      if (c.fs.length > 1) { const n = label(String(c.fs.length), { bg: col, size: 34 }); n.scale.multiplyScalar(0.8); n.position.y = h + 1.8; g.add(n); }
      beacons.add(g);
    });
  }
  placeBeacons(findings);

  // picking: click a beacon (or a structure) to show it; the camera glides to it
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = null, glide = null;
  renderer.domElement.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
    const hit = pickAt(e);
    if (!hit) return;
    const u = hit.object.userData, obj = u.cluster ? hit.object : structureOf(hit.object);
    const at = obj.getWorldPosition(new THREE.Vector3()).setY(0);
    select(at, u.cluster ? 1.6 : 1.9);
    flyTo(at, u.cluster ? 40 : 12);
    onPick(u.cluster ? { findings: u.cluster.fs } : { structure: u.structure });
  });
  function pickAt(e) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    return ray.intersectObjects([...(beacons.visible ? pickables : []), ...(structures.visible ? structures.children : [])], true)[0];
  }
  const structureOf = (o) => { while (o.parent && o.parent !== structures) o = o.parent; return o; };

  // the picked thing gets a ring on the ground
  const halo = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xf2c200, transparent: true, opacity: 0.95, depthTest: false }));
  halo.renderOrder = 4; halo.visible = false; scene.add(halo);
  function select(at, size) { halo.position.copy(at).setY(0.06); halo.scale.setScalar(size); halo.visible = true; }

  // hover: a pointer over anything that opens, a tooltip naming it, and the chainage under the cursor on the road
  const tip = Object.assign(document.createElement("div"), { className: "map3d-tip" }); tip.hidden = true; el.append(tip);
  const roadMeshes = road.children.filter((o) => o.isMesh);
  let hoverRaf = 0;
  renderer.domElement.addEventListener("pointerleave", () => { tip.hidden = true; });
  renderer.domElement.addEventListener("pointermove", (e) => {
    if (e.buttons) { tip.hidden = true; return; }
    cancelAnimationFrame(hoverRaf);
    hoverRaf = requestAnimationFrame(() => {
      const hit = pickAt(e);
      let text = "";
      if (hit) text = describe?.(hit.object.userData.cluster ? { findings: hit.object.userData.cluster.fs } : { structure: hit.object.userData.structure }) || "";
      else {
        const r = ray.intersectObjects(roadMeshes, false)[0];
        if (r) {
          // the chainage under the cursor: projected onto the nearest 100 m segment of the centre line
          let ch = st[0].ch, bd = Infinity;
          for (let i = 1; i < st.length; i++) {
            const a = tf.to(st[i - 1].x, st[i - 1].y), b = tf.to(st[i].x, st[i].y), abx = b.x - a.x, abz = b.z - a.z;
            const u = Math.max(0, Math.min(1, ((r.point.x - a.x) * abx + (r.point.z - a.z) * abz) / (abx * abx + abz * abz || 1)));
            const dd = (a.x + u * abx - r.point.x) ** 2 + (a.z + u * abz - r.point.z) ** 2;
            if (dd < bd) { bd = dd; ch = st[i - 1].ch + u * (st[i].ch - st[i - 1].ch); }
          }
          const tcs = r.object.userData.tcs, m = Math.round(ch);
          text = `Ch. ${Math.floor(m / 1000)}+${String(m % 1000).padStart(3, "0")}${tcs?.tcs ? ` · ${tcs.tcs}` : ""}`;
        }
      }
      renderer.domElement.style.cursor = hit ? "pointer" : "";
      if (!text) { tip.hidden = true; return; }
      const box = el.getBoundingClientRect();
      tip.textContent = text; tip.hidden = false;
      tip.style.left = `${Math.min(e.clientX - box.left + 14, box.width - tip.offsetWidth - 6)}px`;
      tip.style.top = `${Math.max(6, e.clientY - box.top - 34)}px`;
    });
  });

  function flyTo(target, dist = 40) {
    glide = { from: controls.target.clone(), to: target, cam: camera.position.clone().sub(controls.target), t: 0, dist };
    tick();
  }
  function focusChainage(ch, dist, instant = false) {
    const at = locate(st, ch); if (!at) return;
    const to = tf.to(at.x, at.y);
    if (!instant) return flyTo(to, dist);
    const off = camera.position.clone().sub(controls.target); off.setLength(Math.min(off.length(), dist || 40));
    controls.target.copy(to); camera.position.copy(to).add(off); tick();
  }

  let raf = 0;
  function tick() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(function loop() {
      let moving = controls.update();
      if (glide) {
        glide.t = Math.min(1, glide.t + 0.04); const e = 1 - (1 - glide.t) ** 3;
        controls.target.lerpVectors(glide.from, glide.to, e);
        const want = glide.cam.clone().setLength(Math.min(glide.cam.length(), glide.dist));
        camera.position.copy(controls.target).add(glide.cam.clone().lerp(want, e));
        moving = true; if (glide.t >= 1) glide = null;
      }
      // beacons keep about the same size on screen: tall from afar, small enough close up not to hide the structures
      const k = Math.min(1.4, Math.max(0.16, camera.position.distanceTo(controls.target) / 70));
      for (const g of beacons.children) g.scale.setScalar(k);
      for (const g of posts.children) g.scale.setScalar(k);
      renderer.render(scene, camera);
      if (moving) raf = requestAnimationFrame(loop);
    });
  }
  controls.addEventListener("change", tick);
  controls.addEventListener("start", tick);

  function resize() {
    const w = el.clientWidth || 800, h = el.clientHeight || 520;
    renderer.setSize(w, h, false); renderer.domElement.style.width = "100%"; renderer.domElement.style.height = "100%";
    camera.aspect = w / h; camera.updateProjectionMatrix(); tick();
  }
  const ro = new ResizeObserver(resize); ro.observe(el); resize();

  // ground imagery: map tiles stitched into one texture under the road (satellite or street map; needs the internet)
  let imagery = null, imageryKind = "none";
  async function setBackground(kind) {
    imageryKind = kind;
    if (imagery) { scene.remove(imagery); imagery.geometry.dispose(); imagery.material.map?.dispose(); imagery.material.dispose(); imagery = null; }
    const on = kind in TILE_URL;
    ground.visible = grid.visible = !on;
    scene.fog.far = on ? 900 : 520;
    road.traverse((o) => { if (o.material && !(o instanceof THREE.Line)) { o.material.transparent = on; o.material.opacity = on ? 0.55 : 1; } });
    attrib.textContent = on ? TILE_URL[kind].attribution : "";
    if (!on) { tick(); return; }
    const tex = await stitch(kind, data.stations, renderer.capabilities.maxTextureSize);
    if (imageryKind !== kind) { tex.texture.dispose(); return; }  // switched again while loading
    const { lonMin, lonMax, latMin, latMax } = tex;
    // plan metres are linear in lon and lat (equirectangular about the project origin): fit from the end stations
    const a = st[0], b = st[st.length - 1];
    const X = (lon) => a.x + (lon - a.lon) * (b.x - a.x) / (b.lon - a.lon), Y = (lat) => a.y + (lat - a.lat) * (b.y - a.y) / (b.lat - a.lat);
    const p0 = tf.to(X(lonMin), Y(latMin)), p1 = tf.to(X(lonMax), Y(latMax));
    imagery = new THREE.Mesh(new THREE.PlaneGeometry(Math.abs(p1.x - p0.x), Math.abs(p1.z - p0.z)),
      new THREE.MeshBasicMaterial({ map: tex.texture, fog: false }));
    imagery.rotation.x = -Math.PI / 2;
    imagery.position.set((p0.x + p1.x) / 2, -0.3, (p0.z + p1.z) / 2);
    scene.add(imagery); tick();
  }

  return {
    resize, focusChainage, setBackground,
    setFindings(list) { placeBeacons(list); tick(); },
    setLayers({ findings: f, structures: s, curves: c }) { beacons.visible = f; structures.visible = s; curves.visible = c; tick(); },
    tcsTypes: tcsType.size,
    dispose() {
      ro.disconnect(); cancelAnimationFrame(raf); controls.dispose();
      scene.traverse((o) => { o.geometry?.dispose(); [].concat(o.material || []).forEach((m) => { m.map?.dispose(); m.dispose(); }); });
      imagery?.material.map?.dispose(); renderer.dispose(); renderer.domElement.remove(); attrib.remove(); tip.remove();
    },
  };
}
