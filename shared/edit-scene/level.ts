/**
 * Where h(x, y) = 0 over a rectangle, as polylines: marching squares on a grid,
 * with the crossings on shared cell edges joined up into lines.
 */
export function levelLines(h: (x: number, y: number) => number, [x0, x1]: [number, number], [y0, y1]: [number, number], n = 96): [number, number][][] {
  const X = (i: number) => x0 + ((x1 - x0) * i) / n, Y = (j: number) => y0 + ((y1 - y0) * j) / n;
  const v: number[][] = Array.from({ length: n + 1 }, (_, i) => Array.from({ length: n + 1 }, (_, j) => h(X(i), Y(j))));
  const at = new Map<string, [number, number]>();
  const links = new Map<string, string[]>();
  /** The crossing on an edge between two grid corners, if the sign changes there. */
  const cross = (i: number, j: number, di: number, dj: number): string | null => {
    const a = v[i]![j]!, b = v[i + di]![j + dj]!;
    if (!Number.isFinite(a) || !Number.isFinite(b) || (a > 0) === (b > 0)) return null;
    const key = `${i},${j},${di}`;
    if (!at.has(key)) {
      const k = a / (a - b);
      at.set(key, [X(i + di * k), Y(j + dj * k)]);
    }
    return key;
  };
  const link = (p: string, q: string) => {
    links.set(p, [...(links.get(p) ?? []), q]);
    links.set(q, [...(links.get(q) ?? []), p]);
  };
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const e = [cross(i, j, 1, 0), cross(i + 1, j, 0, 1), cross(i, j + 1, 1, 0), cross(i, j, 0, 1)].filter((k): k is string => k !== null);
      if (e.length >= 2) link(e[0]!, e[1]!);
      if (e.length === 4) link(e[2]!, e[3]!);
    }
  const seen = new Set<string>();
  const lines: [number, number][][] = [];
  // Open lines from their ends first, then whatever is left is closed loops.
  const starts = [...links.keys()].sort((p, q) => links.get(p)!.length - links.get(q)!.length);
  for (const start of starts) {
    if (seen.has(start)) continue;
    const line = [start];
    seen.add(start);
    for (let cur = start; ; ) {
      const next = links.get(cur)!.find((k) => !seen.has(k));
      if (!next) {
        if (links.get(cur)!.includes(start) && line.length > 2) line.push(start);
        break;
      }
      seen.add(next);
      line.push(next);
      cur = next;
    }
    lines.push(line.map((k) => at.get(k)!));
  }
  return lines;
}
