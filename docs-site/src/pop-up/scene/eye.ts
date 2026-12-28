/** An eye that goes from one shot to the next, and always sees all of a shot in the part of the window that the words leave free. */
import { MathUtils, PerspectiveCamera, Vector3 } from 'three';
import { clamp, ease, lerp, win } from '../../film/math.ts';
import { glide } from '../plan.ts';

/** When, the place it looks at, how much around it has to be seen (across and up), how high above that place and how far around to the right it is, in degrees. */
export type Shot = readonly [when: number, x: number, y: number, z: number, wide: number, tall: number, high: number, around: number];
export interface Shots {
  /** For a window that is higher than wide, and for the others. */
  readonly narrow: readonly Shot[];
  readonly wide: readonly Shot[];
  /** When the first words go, and when the last ones come. They leave another room for the picture than the ones in between. */
  readonly begins: readonly [from: number, until: number];
  readonly ends: readonly [from: number, until: number];
  /** It may also walk along with somebody: this moves `place`, where it is, and `at`, what it looks at. */
  readonly follow?: (t: number, clock: number, place: Vector3, at: Vector3) => void;
}

/** The part of the window that the words leave free, in pixels. */
export interface Room { readonly x: number; readonly y: number; readonly wide: number; readonly tall: number }
/** At the beginning, while the story goes on, and at the end. */
export type Rooms = readonly [first: Room, later: Room, last: Room];
export interface Eye {
  readonly camera: PerspectiveCamera;
  /** What it looks at. */
  readonly at: Vector3;
  resize(width: number, height: number, rooms: Rooms): void;
  /** `lean` is where the mouse is, from -1 to 1. */
  look(t: number, clock: number, lean: readonly [number, number]): void;
}
export function eye({ narrow, wide, begins, ends, follow }: Shots): Eye {
  const camera = new PerspectiveCamera(40, 1, 0.2, 420);
  const [at, place] = [new Vector3(), new Vector3()];
  let [width, height] = [1, 1];
  const any: Room = { x: 0, y: 0, wide: 1, tall: 1 };
  let rooms: Rooms = [any, any, any];
  return {
    camera, at,
    resize(w, h, all) {
      [width, height, rooms] = [w, h, all];
      [camera.aspect, camera.fov] = [w / h, w > h ? 38 : 50];
    },
    look(t, clock, [right, up]) {
      const keys = width > height ? wide : narrow;
      const value = (which: number) => glide(keys, t, which);
      const [goes, comes] = [ease.inOut(win(...begins, t)), ease.inOut(win(...ends, t))];
      const room = (name: keyof Room) => lerp(lerp(rooms[0][name], rooms[1][name], goes), rooms[2][name], comes);
      const half = Math.tan(MathUtils.degToRad(camera.fov / 2));
      const far = Math.max((value(5) / 2 / half) * (height / room('tall')), (value(4) / 2 / half) * (height / room('wide')));
      const high = MathUtils.degToRad(clamp(value(6) + Math.sin(clock * 0.31) * 0.5 - up * 1.4, 3, 87));
      const around = MathUtils.degToRad(value(7) + Math.sin(clock * 0.23) * 0.8 + right * 3);
      at.set(value(1), value(2), value(3));
      place.set(at.x + Math.sin(around) * Math.cos(high) * far, at.y + Math.sin(high) * far, at.z + Math.cos(around) * Math.cos(high) * far);
      follow?.(t, clock, place, at);
      camera.position.copy(place);
      camera.lookAt(at);
      camera.setViewOffset(width, height, width / 2 - (room('x') + room('wide') / 2), height / 2 - (room('y') + room('tall') / 2), width, height);
    },
  };
}
