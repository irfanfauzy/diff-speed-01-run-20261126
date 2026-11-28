// diff-speed-01-run-20261126: a faster drop-in for makefun-diff 1.0.0.
//
// Same answer, byte for byte: the same line splitting (cut after every
// '\n', a last line without '\n' is a line too), the same common
// prefix/suffix trim, the same Myers greedy search with make.fun's
// tie-break (on equal reach the deletion wins; no edge pruning), and
// the same patch format (context 3, hunks merged at <= 6 kept lines
// apart, '%' after a line with no trailing newline).
//
// What is faster, and why it stays identical:
//  - The Myers search stores no objects at all. For each d it stores
//    one integer per diagonal (the furthest old position reached) in a
//    single preallocated Int32Array, the history of all rows kept. The
//    edit script is recovered by walking that history backwards and
//    re-applying the exact same tie-break the forward search used, so
//    the recovered script is the same first path the forward search
//    found. The baseline instead builds a fresh path object plus a
//    fresh component object per (d, k) step - millions of short-lived
//    objects per case, which is where its time goes.
//  - Lines are never interned or copied: the search itself only moves
//    indices around, and the only line comparisons are the snake steps
//    (a few per thousand search steps on these cases) and the short
//    prefix/suffix scans, all as plain string === on the split parts.
//  - The inner loop carries the next diagonal's removal candidate over
//    from the current insertion candidate (they read the same history
//    slot), steps k by 2, and writes through a running store index.
//
// Dependency-free ES module. No I/O, no network, no randomness: the
// same input always returns the same string.

const KEEP = '=';
const DELETE = '-';
const INSERT = '+';
const CONTEXT = 3;
const FORMAT = 'makefun-diff/1';
/** No path on a diagonal (an old position is always >= -1). */
const NONE = -2;

// Two lines are equal only when they are the same code units, their '\n' (or its
// absence) included: a bare last line is never equal to a line ending in '\n'.
function lineEq(A, aLast, i, B, bLast, j) {
  return A[i] === B[j] && (i < aLast) === (j < bLast);
}

/** Myers V-history, reused across cases (grows as needed). */
let V = new Int32Array(1 << 23);

/**
 * The edit runs of the middle slices a[ap..ap+n) into b[bp..bp+m):
 * [{ kind, count }] in order, exactly the runs makefun-diff's greedy
 * search returns (prefix/suffix already trimmed by the caller).
 */
function editRuns(a, ap, n, aLast, b, bp, m, bLast) {
  let v = V;
  // Row 0: the initial snake from (-1, -1) on diagonal 0.
  let x = -1;
  let y = -1;
  while (x + 1 < n && y + 1 < m && a[ap + x + 1] === b[bp + y + 1] && (ap + x + 1 < aLast) === (bp + y + 1 < bLast)) {
    x++;
    y++;
  }
  v[0] = x;
  if (x + 1 >= n && y + 1 >= m) return [];

  let D = -1;
  let kEnd = 0;
  for (let d = 1; d <= n + m; d++) {
    const rowBase = (d * (d + 1)) >> 1;
    const need = rowBase + d + 1;
    if (need > v.length) {
      let cap = v.length;
      while (cap < need) cap *= 2;
      const grown = new Int32Array(cap);
      grown.set(v);
      v = grown;
    }
    const rb = ((d - 1) * d) >> 1;
    let w = rowBase;
    let k = -d;
    // The insertion candidate of this diagonal is the removal candidate
    // of the next one (same history slot), so carry it over.
    let nextRemove = NONE;
    let done = false;
    for (let pos = 0; pos <= d; pos++, k += 2) {
      const removeX = nextRemove;
      const addX = pos < d ? v[rb + pos] : NONE;
      nextRemove = addX;
      const canRemove = removeX !== NONE && removeX + 1 < n;
      const canAdd = addX !== NONE && addX - k < m;
      if (!canRemove && !canAdd) {
        v[w++] = NONE;
        continue;
      }
      // make.fun's tie-break: furthest into the old text, deletion on a tie.
      const byDel = canRemove ? removeX + 1 : NONE;
      const byIns = canAdd ? addX : NONE;
      let xx = byDel >= byIns ? removeX + 1 : addX;
      let yy = xx - k;
      while (xx + 1 < n && yy + 1 < m && a[ap + xx + 1] === b[bp + yy + 1] && (ap + xx + 1 < aLast) === (bp + yy + 1 < bLast)) {
        xx++;
        yy++;
      }
      v[w++] = xx;
      if (xx + 1 >= n && yy + 1 >= m) {
        D = d;
        kEnd = k;
        done = true;
        break;
      }
    }
    if (done) break;
  }
  V = v;
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');

  // Backtrack the history, re-applying the forward tie-break at each step.
  const rev = [];
  let cx = v[((D * (D + 1)) >> 1) + ((kEnd + D) >> 1)];
  let ck = kEnd;
  for (let d = D; d >= 1; d--) {
    const rb = ((d - 1) * d) >> 1;
    const pos = (ck + d) >> 1;
    const removeX = pos > 0 ? v[rb + pos - 1] : NONE;
    const addX = pos < d ? v[rb + pos] : NONE;
    const canRemove = removeX !== NONE && removeX + 1 < n;
    const canAdd = addX !== NONE && addX - ck < m;
    const byDel = canRemove ? removeX + 1 : NONE;
    const byIns = canAdd ? addX : NONE;
    let prevX;
    let kind;
    if (byDel >= byIns) {
      prevX = removeX;
      kind = DELETE;
    } else {
      prevX = addX;
      kind = INSERT;
    }
    const snake = cx - (kind === DELETE ? prevX + 1 : prevX);
    if (snake > 0) rev.push({ kind: KEEP, count: snake });
    rev.push({ kind, count: 1 });
    cx = prevX;
    ck = kind === DELETE ? ck - 1 : ck + 1;
  }
  if (cx + 1 > 0) rev.push({ kind: KEEP, count: cx + 1 });

  // Reverse and merge consecutive runs of one kind.
  const runs = [];
  for (let i = rev.length - 1; i >= 0; i--) {
    const r = rev[i];
    const lastRun = runs.length > 0 ? runs[runs.length - 1] : undefined;
    if (lastRun !== undefined && lastRun.kind === r.kind) lastRun.count += r.count;
    else runs.push({ kind: r.kind, count: r.count });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, and '%' when it had no newline. */
function written(out, op, parts, last, i) {
  if (i < last) out.push(op, parts[i], '\n');
  else out.push(op, parts[i], '\n%\n');
}

/** makefun-diff 1.0.0's answer for one case's input. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const A = input.old.split('\n');
  const B = input.new.split('\n');
  const aLast = A.length - 1;
  const bLast = B.length - 1;
  const n = aLast + (A[aLast] !== '' ? 1 : 0);
  const m = bLast + (B[bLast] !== '' ? 1 : 0);

  let prefix = 0;
  while (prefix < n && prefix < m && lineEq(A, aLast, prefix, B, bLast, prefix)) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && lineEq(A, aLast, n - 1 - suffix, B, bLast, m - 1 - suffix)) suffix++;

  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(A, prefix, n - prefix - suffix, aLast, B, prefix, m - prefix - suffix, bLast));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // Change runs: each a stretch of deletions and insertions between kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // Hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }

  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) written(out, KEEP, A, aLast, at);
      for (let i = 0; i < c.dels; i++) written(out, DELETE, A, aLast, c.o + i);
      for (let i = 0; i < c.ins; i++) written(out, INSERT, B, bLast, c.p + i);
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) written(out, KEEP, A, aLast, at);
  }
  return out.join('');
}
