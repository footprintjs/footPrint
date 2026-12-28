# The run half of the home page

The first half of the page builds the app on yellow paper. Here it flies in the real world (`../real/`): a run is a flight, and the recorders are on board.
Everything that is said comes from one real run (`run.ts`), made when the site is built. The heap of loose log lines and its second job are drawn, and the page says so. The clock and the memory there have no numbers, because nothing was measured.

| file | its one job |
|---|---|
| `Doors.astro` | Near the top of the page: the two halves of the work, equally large. |
| `Sky.astro` | The parts of this half in their order. |
| `fold.ts`, `paint.ts`, `photo.ts` | The sheet with the plan on it and all its ways to become a plane, as pure numbers; into the page as a drawing; and where its picture goes. |
| `takeoff.ts`, `soar.ts`, `Takeoff.astro` | The opening: the paper of the page tears, the sheet folds itself; loose notes fall on a heap and a second job sorts them; the same notes drop as one chain. Pure numbers, the scroll, the page. |
| `flat.ts`, `real.ts`, `prints.ts` | The two hands that show it: as a drawing, or as real paper. And what is printed on that paper. |
| `course.ts`, `chain.ts` | Where the plane with the chain flies in a wide window, and the rings that hold two pieces together. |
| `run.ts`, `alarm.ts` | The run with a log, a check, a monitor and an alarm. `alarm.ts` is the code that the page shows. |
| `way.ts`, `sky.ts`, `glider.ts` | The way of the plane over the steps, the sky as a moving picture (`../motion/`), and the plane in it as real paper. |
| `tail.ts` | The chain behind that plane: one piece for each event. |
| `notches.ts`, `scroll.ts`, `dials.ts`, `Flight.astro` | Which moment a place on the page shows, the scroll, what moves on the four screens, and the part as a whole. |
| `translator.ts`, `translate.ts`, `board.ts`, `Translate.astro` | A recorder that translates: the code that the page shows, what each tool got in the run, when the board shows it, and the part as a whole. |
| `hop.ts`, `hop.css` | A short flight for the picture of one feature (`../by-feature/pictures/`): the sky above, and the chain or a screen on dark glass below. |
| `Decide.astro` | What people decide on what a recorder says. |
| `race.ts`, `Race.astro`, `writes.ts`, `Writes.astro`, `Hands.astro` | The three ways to attach a recorder: the plane stands still while the step has to write, and a pencil writes the events of the run. |

Rules: without scripts, and when less motion is asked for, everything stands complete on the page. Class names belong to one part, and each part has its own style file.
`picture:to` (seconds) on `[data-takeoff]` or `[data-tape]` holds one moment for a closer look. Checks: `node --test checks/flight.test.mjs`.
