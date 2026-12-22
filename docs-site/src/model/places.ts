/** What each picture shows: where its frames stand, and how many footprints each one has. The script that makes the pictures reports it (../../pictures). */
import spots from './spots.json';

export interface Frame {
  /** The middle, the right edge and the lower edge, in percent of the picture. */
  readonly x: number;
  readonly y: number;
  readonly right: number;
  readonly bottom: number;
  /** All footprints in it, and those that have a light. */
  readonly prints: number;
  readonly lit: number;
}
export type Scene = keyof typeof spots;
export const frames = (scene: Scene): Readonly<Record<string, Frame>> => spots[scene];

/** The width and the height of a picture, in pixels. */
export const sizeOf = (scene: Scene): readonly [number, number] =>
  scene.startsWith('start-tall') ? [1170, 960] : scene.startsWith('start') ? [2560, 1530] : scene.startsWith('order') ? [1400, 1600] : scene === 'one' ? [1200, 900] : [1200, 800];

/** The name of a step in a picture. */
export interface Label {
  /** The frame it belongs to, and the side of the frame where it stands. */
  readonly at: string;
  readonly side?: 'right' | 'below' | 'above' | 'under' | 'corner' | undefined;
  /** Another height than that of the frame, in percent of the picture: above the corner of a way, for example. */
  readonly y?: number | undefined;
  readonly name: string;
  readonly says?: string | undefined;
  /** It had no part in what the picture is about. */
  readonly quiet?: boolean | undefined;
}

/** How often each step ran, and how many of those times count: all of them, if nothing else is said. */
export type Walked = Readonly<Record<string, number | readonly [ran: number, lit: number]>>;
/** A picture shows one certain run. When the run no longer looks like it, the build stops. */
export function shows(scene: Scene, walked: Walked): void {
  for (const [name, { prints, lit }] of Object.entries(frames(scene))) {
    const one = walked[name] ?? 0;
    const [ran, counts] = typeof one === 'number' ? [one, one] : one;
    if (prints !== ran || lit !== counts) throw new Error(`The picture "${scene}" has ${prints} footprints at "${name}", ${lit} of them lit. The run has ${ran} and ${counts}.`);
  }
  const more = Object.keys(walked).filter((name) => !(name in frames(scene)));
  if (more.length) throw new Error(`The picture "${scene}" has no frame for ${more.join(', ')}.`);
}
