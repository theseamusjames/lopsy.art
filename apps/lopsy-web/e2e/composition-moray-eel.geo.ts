import type { Pt } from './composition-moray-eel.steps.ts';
import { bezierPts } from './composition-moray-eel.steps.ts';

// Geometry for the Moray Eel skate badge (1600 x 1600, centred on 800, 800).

export const C: Pt = { x: 800, y: 800 };

/** A point at `r` px from the centre, `deg` degrees clockwise from east. */
export function polar(r: number, deg: number): Pt {
  const a = (deg * Math.PI) / 180;
  return { x: C.x + Math.cos(a) * r, y: C.y + Math.sin(a) * r };
}

/** Chain of cubic segments: [p0, c1, c2, p1, c1, c2, p2, ...]. */
export function chain(pts: Pt[], n = 20): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 3 < pts.length; i += 3) {
    const seg = bezierPts(pts[i]!, pts[i + 1]!, pts[i + 2]!, pts[i + 3]!, n);
    out.push(...(i === 0 ? seg : seg.slice(1)));
  }
  return out;
}

/** Smooth Catmull-Rom spline through the points. */
export function spline(pts: Pt[], n = 14): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)]!, p1 = pts[i]!, p2 = pts[i + 1]!, p3 = pts[Math.min(pts.length - 1, i + 2)]!;
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  out.push(pts[pts.length - 1]!);
  return out;
}

// The eel's spine, from the back of the head (neck) to the tail tip. It runs
// right over the top of the deck, loops down the right side, tucks behind the
// deck at the bottom and curls its tail in the lower left.
export const SPINE_KEYS: Pt[] = [
  { x: 560, y: 794 },
  { x: 680, y: 788 },
  { x: 790, y: 726 },
  { x: 890, y: 672 },
  { x: 1000, y: 672 },
  { x: 1076, y: 752 },
  { x: 1100, y: 868 },
  { x: 1040, y: 980 },
  { x: 920, y: 1050 },
  { x: 780, y: 1068 },
  { x: 660, y: 1040 },
  { x: 578, y: 1012 },
  { x: 544, y: 958 },
  { x: 568, y: 914 },
  { x: 640, y: 912 },
];

export const SPINE = spline(SPINE_KEYS, 12);

/** Half-width of the body at fraction s (0 = neck, 1 = tail tip). */
export function halfWidth(s: number): number {
  const w = s < 0.06 ? 76 - 16 * (s / 0.06)
    : s < 0.25 ? 60 - 6 * ((s - 0.06) / 0.19)
      : s < 0.6 ? 54 - 10 * ((s - 0.25) / 0.35)
        : 44 - 38 * ((s - 0.6) / 0.4);
  return Math.max(4, w);
}

function arcLengths(pts: Pt[]): number[] {
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1]! + Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y));
  return out;
}

function normals(pts: Pt[]): Pt[] {
  return pts.map((_, i) => {
    const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!;
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
    // Left of the direction of travel (screen y points down).
    return { x: dy / l, y: -dx / l };
  });
}

/**
 * Outline of a band along the spine between two offsets (in px, + = left of
 * travel, which is the outer side of the clockwise loop).
 */
export function band(inner: (s: number) => number, outer: (s: number) => number, from = 0, to = 1): Pt[] {
  const L = arcLengths(SPINE), total = L[L.length - 1]!;
  const N = normals(SPINE);
  const left: Pt[] = [], right: Pt[] = [];
  SPINE.forEach((p, i) => {
    const s = L[i]! / total;
    if (s < from || s > to) return;
    const n = N[i]!;
    left.push({ x: p.x + n.x * outer(s), y: p.y + n.y * outer(s) });
    right.push({ x: p.x + n.x * inner(s), y: p.y + n.y * inner(s) });
  });
  return [...left, ...right.reverse()];
}

export const BODY = band((s) => -halfWidth(s), (s) => halfWidth(s));

/** Dorsal fin: a ridge standing proud of the back, fading out near the tail. */
export const FIN = band(
  (s) => halfWidth(s) - 10,
  (s) => halfWidth(s) + (s < 0.05 ? 18 * (s / 0.05) : s < 0.85 ? 18 : 18 * (1 - (s - 0.85) / 0.15)),
  0, 0.97,
);

/** Pale belly stripe along the inner side. */
export const BELLY = band(
  (s) => -halfWidth(s) + 6,
  (s) => -halfWidth(s) + 6 + (halfWidth(s) * 0.75 - 6) * Math.min(1, Math.max(0, (s - 0.06) / 0.08)),
  0.06, 0.92,
);

// ---------------------------------------------------------------------------
// Head (faces left, mouth wide open), traced from the reference photo.
// ---------------------------------------------------------------------------

const RAW_HEAD: Pt[] = chain([
  { x: 700, y: 712 },
  { x: 620, y: 674 }, { x: 520, y: 660 }, { x: 440, y: 648 },
  { x: 380, y: 642 }, { x: 320, y: 650 }, { x: 278, y: 676 },
  { x: 268, y: 684 }, { x: 272, y: 700 }, { x: 292, y: 704 },
  { x: 360, y: 712 }, { x: 430, y: 724 }, { x: 488, y: 756 },
  { x: 440, y: 770 }, { x: 370, y: 800 }, { x: 312, y: 838 },
  { x: 300, y: 848 }, { x: 306, y: 862 }, { x: 330, y: 862 },
  { x: 420, y: 858 }, { x: 580, y: 860 }, { x: 700, y: 814 },
], 18);

/** The dark inside of the open mouth (between the jaws). */
const RAW_MOUTH: Pt[] = chain([
  { x: 288, y: 704 },
  { x: 360, y: 714 }, { x: 430, y: 726 }, { x: 486, y: 757 },
  { x: 440, y: 771 }, { x: 370, y: 801 }, { x: 310, y: 842 },
  { x: 294, y: 800 }, { x: 284, y: 740 }, { x: 288, y: 704 },
], 16);

/** Fangs: [base a, base b, tip]; big ones at the front, raked back towards the throat. */
const RAW_UPPER: Pt[][] = [
  [{ x: 298, y: 705 }, { x: 320, y: 708 }, { x: 320, y: 752 }],
  [{ x: 334, y: 710 }, { x: 350, y: 712 }, { x: 350, y: 734 }],
  [{ x: 364, y: 713 }, { x: 384, y: 716 }, { x: 386, y: 748 }],
  [{ x: 398, y: 718 }, { x: 412, y: 721 }, { x: 416, y: 738 }],
  [{ x: 428, y: 726 }, { x: 446, y: 731 }, { x: 452, y: 752 }],
  [{ x: 460, y: 738 }, { x: 474, y: 745 }, { x: 480, y: 758 }],
];

const RAW_LOWER: Pt[][] = [
  [{ x: 312, y: 836 }, { x: 330, y: 826 }, { x: 338, y: 788 }],
  [{ x: 346, y: 816 }, { x: 360, y: 808 }, { x: 366, y: 786 }],
  [{ x: 378, y: 797 }, { x: 396, y: 788 }, { x: 406, y: 760 }],
  [{ x: 420, y: 780 }, { x: 434, y: 775 }, { x: 442, y: 760 }],
  [{ x: 450, y: 770 }, { x: 462, y: 766 }, { x: 472, y: 756 }],
];

// The head was first sketched at 1:1, then enlarged 22% about the neck and
// pushed 40 px right so the snout breaks over the ring.
const HS = 1.22;
function hx(p: Pt): Pt { return { x: (p.x - 650) * HS + 690, y: (p.y - 790) * HS + 790 }; }

export const HEAD = RAW_HEAD.map(hx);
export const MOUTH = RAW_MOUTH.map(hx);
export const UPPER_TEETH = RAW_UPPER.map((t) => t.map(hx));
export const GILL = { x: 668, y: 806, rx: 10, ry: 7 };
/** A scowling brow ridge over the eye: low at the front, rising towards the back. */
export const BROW = { a: hx({ x: 432, y: 664 }), b: hx({ x: 508, y: 646 }) };
export const LOWER_TEETH = RAW_LOWER.map((t) => t.map(hx));
export const EYE = { ...hx({ x: 470, y: 690 }), r: 30 };
export const NOSTRIL = hx({ x: 300, y: 670 });

/** Points along the spine at fractions of its length (for brush strokes). */
export function spineAt(from: number, to: number, n: number, offset = 0): Pt[] {
  const L = arcLengths(SPINE), total = L[L.length - 1]!;
  const N = normals(SPINE);
  const out: Pt[] = [];
  for (let k = 0; k <= n; k++) {
    const target = (from + (to - from) * (k / n)) * total;
    let i = 1;
    while (i < L.length - 1 && L[i]! < target) i++;
    const p = SPINE[i]!, nn = N[i]!;
    out.push({ x: p.x + nn.x * offset, y: p.y + nn.y * offset });
  }
  return out;
}
