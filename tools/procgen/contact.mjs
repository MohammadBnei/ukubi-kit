// procgen/contact: a pairwise contact check of a model's parts, so a floating part or a part sunk into another by
// mistake shows up in validation (docs/procedural.md). A part is one primitive (Mesh numbers them, and add() keeps a
// sub-assembly's parts apart). Two parts are compared by their axis-aligned bounds (ponytail: a turned or tilted part's box is bigger than
// the part, so a model that interpenetrates by design opts out, see below).
//
// For each pair, over the three axes: gap = the largest separation (positive when the boxes are apart), depth = the
// smallest overlap, size = the longest side of the smaller part.
//   INTERSECTING  one box inside the other (every side deeper than TOUCH), or depth > SINK_FRACTION of the smaller
//                 part's size (a pipe through a roof, a window sunk half its depth: fine; a box sunk into a box: not)
//   CONTACT       gap ≤ TOUCH      touching (or overlapping a little)
//   NEAR_GAP      TOUCH < gap ≤ GAP  apart by a sliver: looks like a mistake
//   APART         otherwise
// A part floats when no chain of CONTACT or INTERSECTING parts leads from it to the ground (a part with min y ≤ TOUCH;
// the ground is y = 0). Hits are reported per kind: INTERSECTING, NEAR_GAP, floating.
// A kit opts a model out with a count and a reason per kind:
// `export const contactOk = { turtle: { INTERSECTING: { n: 7, why: '…' } } }`; the check fails when the count
// changes, so a new mistake cannot hide behind an old opt-out. The defaults hold ukubi's models as they are.
export const TOUCH = 0.002;
export const GAP = 0.008;
export const SINK_FRACTION = 0.5;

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
    depth = Infinity,
    size = [0, 0];
  for (let i = 0; i < 3; i++) {
    gap = Math.max(gap, a.lo[i] - b.hi[i], b.lo[i] - a.hi[i]);
    depth = Math.min(depth, Math.min(a.hi[i], b.hi[i]) - Math.max(a.lo[i], b.lo[i]));
    size = [Math.max(size[0], a.hi[i] - a.lo[i]), Math.max(size[1], b.hi[i] - b.lo[i])];
  }
  const within = (x, y) => [0, 1, 2].every(i => x.lo[i] > y.lo[i] + TOUCH && x.hi[i] < y.hi[i] - TOUCH);
  const sunk = within(a, b) || within(b, a) || depth > SINK_FRACTION * Math.min(...size);
  const kind = sunk ? 'INTERSECTING' : gap <= TOUCH ? 'CONTACT' : gap <= GAP ? 'NEAR_GAP' : 'APART';
  return { kind, gap, depth };
}

/** contactProblems: what is wrong with how the parts meet → strings, like Mesh.problems(). ok: {kind: {n, why}}, the
 *  hits a model may have. */
export function contactProblems(mesh, ok = {}) {
  const ps = parts(mesh),
    hits = { INTERSECTING: [], NEAR_GAP: [], floating: [] },
    fmt = p => `[${p.lo.map(v => v.toFixed(2))}]..[${p.hi.map(v => v.toFixed(2))}]`,
    up = ps.map((_, i) => i),
    find = i => {
      while (up[i] !== i) i = up[i];
      return i;
    };
  ps.forEach((a, i) => {
    ps.forEach((b, j) => {
      if (j <= i) return;
      const { kind, gap, depth } = classify(a, b);
      if (kind === 'CONTACT' || kind === 'INTERSECTING') {
        up[find(i)] = find(j);
      }
      if (kind === 'INTERSECTING') hits[kind].push(`by ${depth.toFixed(3)}: part ${fmt(a)} and part ${fmt(b)}`);
      if (kind === 'NEAR_GAP') hits[kind].push(`of ${gap.toFixed(3)}: part ${fmt(a)} and part ${fmt(b)}`);
    });
  });
  const grounded = new Set(ps.flatMap((p, i) => (p.lo[1] <= TOUCH ? [find(i)] : [])));
  ps.forEach((p, i) => {
    if (!grounded.has(find(i))) hits.floating.push(`part ${fmt(p)}`);
  });
  const out = [];
  for (const [kind, list] of Object.entries(hits)) {
    const allowed = ok[kind];
    if (allowed === undefined) out.push(...list.map(h => `${kind} ${h}`));
    else if (list.length !== allowed.n)
      out.push(
        `${kind}: ${list.length} hits, the opt-out (${allowed.why}) says ${allowed.n}`,
        ...list.map(h => `  ${h}`)
      );
  }
  return out;
}
