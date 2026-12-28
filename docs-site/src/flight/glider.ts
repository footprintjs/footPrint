/** The plane behind the window of the panel, as real paper. */
import { air } from '../real/scene/air.ts';
import { folded } from '../real/scene/paper.ts';
import { NAMES, solid, type Pose } from './fold.ts';
import { plan as print, YELLOW } from './prints.ts';

/** Shows the plane as it is held, over the drawing that it belongs to. */
export type Glider = (pose: Pose, drawing: SVGSVGElement) => void;

export function glider(canvas: HTMLCanvasElement): Glider {
  const world = air(canvas, 1024);
  const sheet = folded(print(NAMES), YELLOW);
  world.scene.add(sheet.mesh);
  world.sky();
  return (pose, drawing) => {
    const [place, to] = [canvas.getBoundingClientRect(), drawing.getScreenCTM()];
    if (!to || !place.width) return;
    const [wide, high] = [canvas.clientWidth, canvas.clientHeight];
    if (world.size.wide !== wide || world.size.high !== high) world.resize(wide, high, Math.min(devicePixelRatio, 2));
    sheet.set(solid({ ...pose, at: [to.a * pose.at[0] + to.e - place.left, to.d * pose.at[1] + to.f - place.top], size: to.a * pose.size }), world.size);
    world.draw();
  };
}
