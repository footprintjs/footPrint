/** Puts the paper plane into a drawing of the page, again for each moment. */
import { inked, plane, type Pose } from './fold.ts';

export function painter(group: Element): (pose: Pose, ink: number) => void {
  const paths = [...group.querySelectorAll('path')];
  return (pose, ink) => {
    const marks = plane(pose);
    while (paths.length < marks.length) paths.push(group.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'path')));
    paths.forEach((path, i) => {
      const mark = marks[i];
      if (!mark) path.setAttribute('d', '');
      else for (const [name, value] of Object.entries(inked(mark, ink))) if (path.getAttribute(name) !== value) path.setAttribute(name, value);
    });
  };
}
