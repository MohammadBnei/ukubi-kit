// procgen/contact: a pairwise contact check of a model's parts, so a floating part or a part sunk into another by
// mistake shows up in validation (docs/procedural.md). A part is one primitive (Mesh numbers them, and add() keeps a
// sub-assembly's parts apart). Two parts are compared by their axis-aligned bounds (ponytail: a turned or tilted part's box is bigger than
// the part, so a model that interpenetrates by design opts out, see below).
//
// For each pair, over the three axes: gap = the largest separation (positive when the boxes are apart), depth = the
// smallest overlap.
//   INTERSECTING  depth > SINK     the boxes overlap deeper than a slab's rim or a window's half-depth
//   CONTACT       gap ≤ TOUCH      touching (or overlapping a little)
//   NEAR_GAP      TOUCH < gap ≤ GAP  apart by a sliver: looks like a mistake
//   APART         otherwise
// A kit opts a model out of a kind with a reason: `export const contactOk = { turtle: { INTERSECTING: 'why' } }` in its
// module (kinds: INTERSECTING, NEAR_GAP, floating). Nothing else is opt-out: the defaults hold ukubi's models as they are.
// A part with no CONTACT or INTERSECTING neighbour, and not standing on the ground (min y ≤ TOUCH), floats.
export const TOUCH = 0.002;
export const GAP = 0.008;
export const SINK = 0.2;

/** parts: the mesh's parts (one per primitive, see Mesh), each {lo, hi}. */
export function parts(mesh) {
  const by = new Map();
  for (const t of mesh.tris) {
    if (!by.has(t.part)) by.set(t.part, { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] });
    const b = by.get(t.part);
    for (const p of t.p)
      for (let i = 0; i < 3; i++) {
        b.lo[i] = Math.min(b.lo[i], p[i]);
        b.hi[i] = Math.max(b.hi[i], p[i]);
      }
  }
  return [...by.values()];
}

/** classify: how two parts' bounds relate → {kind, gap, depth}. */
export function classify(a, b) {
  let gap = -Infinity,
    depth = Infinity;
  for (let i = 0; i < 3; i++) {
    const s = Math.max(a.lo[i] - b.hi[i], b.lo[i] - a.hi[i]);
    gap = Math.max(gap, s);
    depth = Math.min(depth, Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i]));
  }
  const kind = depth > SINK ? 'INTERSECTING' : gap <= TOUCH ? 'CONTACT' : gap <= GAP ? 'NEAR_GAP' : 'APART';
  return { kind, gap, depth };
}

/** contactProblems: what is wrong with how the parts meet → strings, like Mesh.problems(). ok: {kind: reason} of
 *  the kinds this model may have. */
export function contactProblems(mesh, ok = {}) {
  const ps = parts(mesh),
    out = [],
    fmt = p => `[${p.lo.map(v => v.toFixed(2))}]..[${p.hi.map(v => v.toFixed(2))}]`,
    say = (kind, msg) => {
      if (!ok[kind]) out.push(`${kind} ${msg}`);
    },
    touching = new Set();
  ps.forEach((a, i) => {
    ps.forEach((b, j) => {
      if (j <= i) return;
      const { kind, gap, depth } = classify(a, b);
      if (kind === 'CONTACT' || kind === 'INTERSECTING') touching.add(i).add(j);
      if (kind === 'INTERSECTING') say(kind, `by ${depth.toFixed(3)}: part ${fmt(a)} and part ${fmt(b)}`);
      if (kind === 'NEAR_GAP') say(kind, `of ${gap.toFixed(3)}: part ${fmt(a)} and part ${fmt(b)}`);
    });
  });
  ps.forEach((p, i) => {
    if (!touching.has(i) && p.lo[1] > TOUCH && ps.length > 1) say('floating', `part ${fmt(p)}`);
  });
  return out;
}
