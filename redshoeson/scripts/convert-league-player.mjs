// Converts the League-Soccer player (fullbody.ase skin, player.object rig, base.anim and *.anim clips)
// into a single skinned GLB. Usage: node scripts/convert-league-player.mjs [League-Soccer/data] [out.glb]
import fs from 'node:fs';
import path from 'node:path';

const DATA = path.resolve(process.argv[2] ?? 'C:/Users/osman/Downloads/League-Soccer/data');
const OUT = path.resolve(process.argv[3] ?? 'public/player.glb');
const PLAYERS = path.join(DATA, 'media/objects/players');
const ANIM_DIR = path.join(DATA, 'media/animations');
const JOINT_COUNT = 13;

// ---- quaternion / matrix helpers (quaternions are [x, y, z, w]) ----
const S = Math.SQRT1_2;
const C_Q = [-S, 0, 0, S]; // rotation of -90 deg about X: Z-up -> Y-up
const C_Q_CONJ = [S, 0, 0, S];
const quatMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const quatNorm = (q) => {
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return q.map((v) => v / l);
};
const toGLVec = ([x, y, z]) => [x, z, -y];
const toGLQuat = (q) => quatNorm(quatMul(quatMul(C_Q, q), C_Q_CONJ));
const normalize3 = ([x, y, z]) => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};

// Column-major 4x4 from translation + quaternion.
function mat4FromTR(t, q) {
  const [x, y, z, w] = q;
  const xx = x * x, yy = y * y, zz = z * z;
  const xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    1 - 2 * (yy + zz), 2 * (xy + wz), 2 * (xz - wy), 0,
    2 * (xy - wz), 1 - 2 * (xx + zz), 2 * (yz + wx), 0,
    2 * (xz + wy), 2 * (yz - wx), 1 - 2 * (xx + yy), 0,
    t[0], t[1], t[2], 1,
  ];
}
function mat4Mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0;
    for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
    o[c * 4 + r] = s;
  }
  return o;
}
// Inverse of a rigid transform (rotation + translation), column-major.
function rigidInverse(m) {
  const inv = new Array(16).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) inv[j * 4 + i] = m[i * 4 + j];
  for (let i = 0; i < 3; i++) {
    let s = 0;
    for (let k = 0; k < 3; k++) s += m[i * 4 + k] * m[12 + k];
    inv[12 + i] = -s;
  }
  inv[15] = 1;
  return inv;
}

// ---- parsers ----
const readLines = (file) => fs.readFileSync(file, 'utf8').split(/\r?\n/);

// player.object is an XML-like tree; its top-level <node> is the body under an implicit 'player' root.
function parsePlayerObject(file) {
  const root = { name: 'player', pos: [0, 0, 0], children: [] };
  const stack = [root];
  let pending = null;
  for (const raw of readLines(file)) {
    const t = raw.trim();
    if (t === '<node>') {
      const n = { name: '', pos: [0, 0, 0], children: [] };
      stack[stack.length - 1].children.push(n);
      stack.push(n);
      pending = n;
    } else if (t === '</node>') {
      stack.pop();
    } else if (pending && t.startsWith('<name>')) {
      pending.name = t.slice(6, -7);
      pending = null;
    } else if (t.startsWith('<position>')) {
      stack[stack.length - 1].pos = t.slice(10, -11).split(',').map((s) => Number(s.trim()));
    }
  }
  return root;
}

// Anim lines: name,frame,v...,frame,v... (3 values per key for 'player', 4 quaternion values otherwise).
function parseAnim(file) {
  const tracks = new Map();
  for (const raw of readLines(file)) {
    const t = raw.trim();
    if (!t || t.startsWith('extension') || t.startsWith('<')) continue;
    const parts = t.split(',');
    const name = parts[0];
    const width = name === 'player' ? 3 : 4;
    const vals = parts.slice(1).filter((s) => s !== '').map(Number);
    const keys = [];
    for (let i = 0; i + width < vals.length; i += 1 + width) {
      keys.push({ frame: vals[i], v: vals.slice(i + 1, i + 1 + width) });
    }
    if (keys.length) tracks.set(name, keys);
  }
  return tracks;
}

// fullbody.ase: geometry per GEOMOBJECT, UVs, per-corner normals, vertex colours (joint weights), materials.
function parseAse(file) {
  const materials = new Map(); // material id -> diffuse bitmap path
  const objects = [];
  let curMat = -1;
  let inDiffuse = false;
  let obj = null;
  for (const raw of readLines(file)) {
    const p = raw.trim().split(/\s+/);
    switch (p[0]) {
      case '*MATERIAL':
        curMat = Number(p[1]);
        inDiffuse = false;
        break;
      case '*MAP_DIFFUSE':
        inDiffuse = true;
        break;
      case '*BITMAP':
        if (inDiffuse && !materials.has(curMat)) materials.set(curMat, p[1].replace(/"/g, ''));
        inDiffuse = false;
        break;
      case '*GEOMOBJECT':
        obj = { verts: [], faces: [], tverts: [], tfaces: [], normals: [], colors: [], colorFaces: [], mat: -1 };
        objects.push(obj);
        break;
      case '*MESH_VERTEX':
        obj.verts.push([Number(p[2]), Number(p[3]), Number(p[4])]);
        break;
      case '*MESH_FACE':
        obj.faces.push([Number(p[3]), Number(p[5]), Number(p[7])]);
        break;
      case '*MESH_TVERT':
        obj.tverts.push([Number(p[2]), 1 - Number(p[3])]);
        break;
      case '*MESH_TFACE':
        obj.tfaces.push([Number(p[2]), Number(p[3]), Number(p[4])]);
        break;
      case '*MESH_VERTEXNORMAL':
        obj.normals.push([Number(p[2]), Number(p[3]), Number(p[4])]);
        break;
      case '*MESH_VERTCOL':
        obj.colors.push([0, 1, 2].map((i) => Math.round(Number(p[2 + i]) * 255)));
        break;
      case '*MESH_CFACE':
        obj.colorFaces.push([Number(p[2]), Number(p[3]), Number(p[4])]);
        break;
      case '*MATERIAL_REF':
        obj.mat = Number(p[1]);
        break;
    }
  }
  return { materials, objects };
}

// ---- GLB writer ----
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
class GlbBuilder {
  constructor() {
    this.chunks = [];
    this.length = 0;
    this.bufferViews = [];
    this.accessors = [];
  }
  addView(typed) {
    const pad = (4 - (this.length % 4)) % 4;
    if (pad) {
      this.chunks.push(new Uint8Array(pad));
      this.length += pad;
    }
    const bytes = new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength);
    this.chunks.push(bytes);
    this.bufferViews.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.byteLength });
    this.length += bytes.byteLength;
    return this.bufferViews.length - 1;
  }
  addAccessor(typed, componentType, type, withMinMax = false) {
    const view = this.addView(typed);
    const acc = { bufferView: view, componentType, count: typed.length / NCOMP[type], type };
    if (withMinMax) {
      const n = NCOMP[type];
      acc.min = [];
      acc.max = [];
      for (let c = 0; c < n; c++) {
        let lo = Infinity, hi = -Infinity;
        for (let i = c; i < typed.length; i += n) {
          lo = Math.min(lo, typed[i]);
          hi = Math.max(hi, typed[i]);
        }
        acc.min.push(lo);
        acc.max.push(hi);
      }
    }
    this.accessors.push(acc);
    return this.accessors.length - 1;
  }
  toGLB(json) {
    json.buffers = [{ byteLength: this.length }];
    json.bufferViews = this.bufferViews;
    json.accessors = this.accessors;
    let jsonStr = JSON.stringify(json);
    while (jsonStr.length % 4) jsonStr += ' ';
    const jsonBytes = Buffer.from(jsonStr, 'utf8');
    const binLen = this.length + ((4 - (this.length % 4)) % 4);
    const total = 12 + 8 + jsonBytes.length + 8 + binLen;
    const out = Buffer.alloc(total);
    let o = 0;
    out.writeUInt32LE(0x46546c67, o); o += 4; // 'glTF'
    out.writeUInt32LE(2, o); o += 4;
    out.writeUInt32LE(total, o); o += 4;
    out.writeUInt32LE(jsonBytes.length, o); o += 4;
    out.writeUInt32LE(0x4e4f534a, o); o += 4; // 'JSON'
    jsonBytes.copy(out, o); o += jsonBytes.length;
    out.writeUInt32LE(binLen, o); o += 4;
    out.writeUInt32LE(0x004e4942, o); o += 4; // 'BIN'
    let p = o;
    for (const c of this.chunks) {
      out.set(c, p);
      p += c.byteLength;
    }
    return out;
  }
}

// ---- skeleton ----
const playerTree = parsePlayerObject(path.join(PLAYERS, 'player.object'));
const joints = [];
(function collect(node) {
  for (const c of node.children) {
    joints.push(c);
    collect(c);
  }
})(playerTree);
if (joints.length !== JOINT_COUNT) throw new Error(`expected ${JOINT_COUNT} joints, got ${joints.length}`);

// base.anim holds the rest rotations the fullbody skin is authored in (first key of each bone).
const baseTracks = parseAnim(path.join(DATA, 'media/animations/base.anim.util'));
const baseRot = (name) => {
  const keys = baseTracks.get(name);
  if (!keys) {
    console.warn(`base pose missing for ${name}, using identity`);
    return [0, 0, 0, 1];
  }
  return keys[0].v;
};

// glTF nodes: 0 = player root, then the joints in pre-order (same order as humanoidbase GetNodes).
const nodes = [{ name: 'player', translation: [0, 0, 0], rotation: [0, 0, 0, 1], children: [] }];
const nodeByName = new Map([['player', 0]]);
const parentOf = [-1];
(function walk(src, parentIdx) {
  for (const c of src.children) {
    const idx = nodes.length;
    nodes.push({
      name: c.name,
      translation: toGLVec(c.pos),
      rotation: toGLQuat(baseRot(c.name)),
      children: [],
    });
    parentOf.push(parentIdx);
    nodeByName.set(c.name, idx);
    nodes[parentIdx].children.push(idx);
    walk(c, idx);
  }
})(playerTree, 0);

// Parents always precede children in this ordering, so a single pass gives world transforms.
const world = [];
for (let i = 0; i < nodes.length; i++) {
  const local = mat4FromTR(nodes[i].translation, nodes[i].rotation);
  world[i] = i === 0 ? local : mat4Mul(world[parentOf[i]], local);
}
for (const n of nodes) if (!n.children.length) delete n.children;

const builder = new GlbBuilder();

// Skin: inverse bind matrices from the base pose.
const jointNodeIdx = joints.map((j) => nodeByName.get(j.name));
const ibm = new Float32Array(JOINT_COUNT * 16);
jointNodeIdx.forEach((ni, j) => ibm.set(rigidInverse(world[ni]), j * 16));
const ibmAcc = builder.addAccessor(ibm, 5126, 'MAT4');

// Vertex colour -> joint weights (same decoding as humanoidbase.cpp PrepareFullbodyModel).
const colorByPos = new Map();
const { materials, objects } = parseAse(path.join(PLAYERS, 'models/fullbody.ase'));
const posKey = (v) => v.join(',');
for (const o of objects) {
  for (let f = 0; f < o.faces.length; f++) {
    for (let k = 0; k < 3; k++) {
      const key = posKey(o.verts[o.faces[f][k]]);
      if (!colorByPos.has(key)) colorByPos.set(key, o.colors[o.colorFaces[f][k]]);
    }
  }
}

let missingColor = 0;
function influences(p) {
  const col = colorByPos.get(posKey(p));
  const entries = [];
  if (col) {
    for (const c of col) {
      const j = Math.floor(c / 10);
      const w = (c - j * 10) / 9;
      if (w > 0.01) entries.push({ j, w });
    }
  } else {
    missingColor++;
  }
  if (!entries.length) entries.push({ j: 0, w: 1 });
  const sum = entries.reduce((s, e) => s + e.w, 0);
  const joints4 = [0, 0, 0, 0];
  const weights4 = [0, 0, 0, 0];
  entries.slice(0, 4).forEach((e, i) => {
    joints4[i] = e.j;
    weights4[i] = e.w / sum;
  });
  return { joints4, weights4 };
}

// One shared vertex stream (one entry per face corner); indices are grouped per material.
const positions = [], normals = [], uvs = [], jointIdx = [], jointW = [];
const indicesByMat = new Map();
let vertexCount = 0;
for (const o of objects) {
  for (let f = 0; f < o.faces.length; f++) {
    for (let k = 0; k < 3; k++) {
      const p = o.verts[o.faces[f][k]];
      const n = normalize3(toGLVec(o.normals[3 * f + k] ?? [0, 0, 1]));
      const t = o.tverts[o.tfaces[f][k]] ?? [0, 0];
      const inf = influences(p);
      positions.push(...toGLVec(p));
      normals.push(...n);
      uvs.push(t[0], t[1]);
      jointIdx.push(...inf.joints4);
      jointW.push(...inf.weights4);
      if (!indicesByMat.has(o.mat)) indicesByMat.set(o.mat, []);
      indicesByMat.get(o.mat).push(vertexCount++);
    }
  }
}

const accPos = builder.addAccessor(new Float32Array(positions), 5126, 'VEC3', true);
const accNrm = builder.addAccessor(new Float32Array(normals), 5126, 'VEC3');
const accUv = builder.addAccessor(new Float32Array(uvs), 5126, 'VEC2');
const accJoints = builder.addAccessor(new Uint8Array(jointIdx), 5121, 'VEC4');
const accWeights = builder.addAccessor(new Float32Array(jointW), 5126, 'VEC4');

// Textures: diffuse maps only (normal maps are not embedded).
const images = [];
const textures = [];
const gltfMaterials = [];
const matIndex = new Map();
const imageIndexByFile = new Map();
const mimeOf = (f) => (f.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg');
function resolveBitmap(rel) {
  const direct = path.join(DATA, rel);
  if (fs.existsSync(direct)) return direct;
  const alt = path.join(DATA, rel.replace('objects/players/', 'objects/players/textures/'));
  return fs.existsSync(alt) ? alt : null;
}
for (const [aseId, bitmap] of materials) {
  if (!indicesByMat.has(aseId)) continue;
  const file = resolveBitmap(bitmap.replace(/\\/g, '/'));
  const name = path.basename(bitmap, path.extname(bitmap));
  const mat = { name, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 0.9 }, doubleSided: false };
  if (file) {
    if (!imageIndexByFile.has(file)) {
      const view = builder.addView(new Uint8Array(fs.readFileSync(file)));
      images.push({ name, bufferView: view, mimeType: mimeOf(file) });
      imageIndexByFile.set(file, images.length - 1);
      textures.push({ source: images.length - 1 });
    }
    mat.pbrMetallicRoughness.baseColorTexture = { index: imageIndexByFile.get(file) };
  } else {
    console.warn(`texture not found: ${bitmap}`);
    mat.pbrMetallicRoughness.baseColorFactor = [0.8, 0.8, 0.8, 1];
  }
  gltfMaterials.push(mat);
  matIndex.set(aseId, gltfMaterials.length - 1);
}

const primitives = [];
for (const [aseId, idxs] of indicesByMat) {
  const prim = {
    attributes: { POSITION: accPos, NORMAL: accNrm, TEXCOORD_0: accUv, JOINTS_0: accJoints, WEIGHTS_0: accWeights },
    indices: builder.addAccessor(new Uint32Array(idxs), 5125, 'SCALAR'),
    mode: 4,
  };
  if (matIndex.has(aseId)) prim.material = matIndex.get(aseId);
  primitives.push(prim);
}

// Animations: each .anim becomes a clip named by its path (e.g. "ballcontrol/idle/000").
const clipFiles = [];
(function listAnims(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listAnims(full);
    else if (entry.name.endsWith('.anim')) clipFiles.push(full);
  }
})(ANIM_DIR);

const animations = [];
let unknownTracks = 0;
for (const file of clipFiles) {
  const tracks = parseAnim(file);
  const channels = [];
  const samplers = [];
  for (const [name, keys] of tracks) {
    const node = nodeByName.get(name);
    if (node === undefined) {
      unknownTracks++;
      continue;
    }
    const isRoot = name === 'player';
    const sorted = keys.slice().sort((a, b) => a.frame - b.frame);
    const times = [];
    const values = [];
    let prev = null;
    for (const k of sorted) {
      const t = k.frame / 100; // frames are 10 ms each (humanoidbase.cpp GetFrameCount * 10)
      if (times.length && times[times.length - 1] === t) continue;
      let v = isRoot ? toGLVec(k.v) : toGLQuat(k.v);
      if (!isRoot && prev && prev[0] * v[0] + prev[1] * v[1] + prev[2] * v[2] + prev[3] * v[3] < 0) {
        v = v.map((x) => -x); // keep the short quaternion path between keys
      }
      if (!isRoot) prev = v;
      times.push(t);
      values.push(...v);
    }
    const input = builder.addAccessor(new Float32Array(times), 5126, 'SCALAR', true);
    const output = builder.addAccessor(new Float32Array(values), 5126, isRoot ? 'VEC3' : 'VEC4');
    samplers.push({ input, output, interpolation: 'LINEAR' });
    channels.push({
      sampler: samplers.length - 1,
      target: { node, path: isRoot ? 'translation' : 'rotation' },
    });
  }
  if (!channels.length) continue;
  const clipName = path.relative(ANIM_DIR, file).replace(/\.anim$/, '').split(path.sep).join('/');
  animations.push({ name: clipName, channels, samplers });
}

const meshNode = nodes.length;
nodes.push({ name: 'league_player', mesh: 0, skin: 0 });

const json = {
  asset: { version: '2.0', generator: 'redshoefootball convert-league-player' },
  scene: 0,
  scenes: [{ nodes: [0, meshNode] }],
  nodes,
  meshes: [{ name: 'fullbody', primitives }],
  skins: [{ joints: jointNodeIdx, skeleton: 0, inverseBindMatrices: ibmAcc }],
  materials: gltfMaterials,
  textures,
  images,
  animations,
};

fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, builder.toGLB(json));
console.log(JSON.stringify({
  out: OUT,
  bytes: fs.statSync(OUT).size,
  vertices: vertexCount,
  primitives: primitives.length,
  images: images.length,
  clips: animations.length,
  unknownTracks,
  missingColorVertices: missingColor,
}));
