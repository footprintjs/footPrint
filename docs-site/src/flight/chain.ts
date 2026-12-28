/** What holds the pieces of the chain together: one ring through the edges of two neighbours. Pure numbers. */

/** A piece of paper: its middle, how far it is turned in degrees, and how large it is. From `loose` 1 to 0 its holes go from the middle to their sides. */
export interface Piece { readonly x: number; readonly y: number; readonly r: number; readonly wide: number; readonly high: number; readonly loose?: number }

const round = (r: number) => [Math.cos((r * Math.PI) / 180), Math.sin((r * Math.PI) / 180)] as const;
/** So far beside the middle of a piece, as a part of its width, the ring to the next one goes out, and the one from the last one comes in. */
export type Sides = readonly [out: number, into: number];
/** Where the ring to another piece goes through this one, a little inside of its edge. Both have their own side. */
export function hole({ x, y, r, wide, high, loose = 0 }: Piece, to: Piece, aside: number, other: number): readonly [x: number, y: number] {
  const [[c, s], [c2, s2]] = [round(r), round(to.r)];
  const [from, far] = [aside * wide * (1 - loose), other * to.wide * (1 - (to.loose ?? 0))];
  const [dx, dy] = [to.x + far * c2 - x - from * c, to.y + far * s2 - y - from * s];
  const [across, down] = [dx * c + dy * s, dy * c - dx * s];
  const deep = Math.min(7, high * 0.12);
  const u = Math.min((wide / 2 - Math.abs(from) - deep) / Math.max(1e-6, Math.abs(across)), (high / 2 - deep) / Math.max(1e-6, Math.abs(down)));
  return [x + from * c + (across * c - down * s) * u, y + from * s + (across * s + down * c) * u];
}

const n = (value: number) => value.toFixed(1);
/** The rings between the pieces, as one path. */
export function rings(pieces: readonly Piece[], [out, into]: Sides = [0, 0]): string {
  return pieces.slice(1).map((piece, i) => {
    const before = pieces[i]!;
    const [[ax, ay], [bx, by]] = [hole(before, piece, out, into), hole(piece, before, into, out)];
    const long = Math.hypot(bx - ax, by - ay) || 1e-6;
    const [half, thin, x, y] = [long / 2 + 1.5, Math.min(6, 2.4 + piece.high * 0.045), ((bx - ax) / long) * 1.5, ((by - ay) / long) * 1.5];
    const arc = (to: string) => `A${n(half)} ${n(Math.min(thin, half))} ${n((Math.atan2(y, x) * 180) / Math.PI)} 1 1 ${to}`;
    const [from, to] = [`${n(ax - x)} ${n(ay - y)}`, `${n(bx + x)} ${n(by + y)}`];
    return `M${from}${arc(to)}${arc(from)}Z`;
  }).join('');
}
