/** The flow stops at a question. What it knows is put away as text, and night falls. The answer wakes it up. */
import { Scene, stay } from '../motion/iso.ts';
import { OWNER, person } from '../motion/person.ts';
import { Track } from '../motion/track.ts';
import { ask } from './charts.ts';
import { sentence, sure, tape, wrote } from './tape.ts';
import type { Shown } from './shapes.ts';
import { WORLDS } from './worlds.ts';

export async function askPicture(): Promise<Shown> {
  const run = await tape(ask, { answer: { approved: true } });
  const kept = JSON.parse(run.kept ?? '{}') as { sharedState?: { amount?: number }; pausedStageId?: string; pauseData?: { question?: string } };
  const [refund] = wrote(run, 'pay', 'refund');
  sure('ask', kept.pausedStageId === 'person' && kept.sharedState?.amount === 299 && Boolean(kept.pauseData?.question) && refund === 'sent');

  const s = new Scene(WORLDS.ask);
  s.way([[[-220, 0], [220, 0]]]);
  const claim = s.block([-142, 0], 'Claim', { w: 80 });
  const asks = s.block([-14, 0], 'Ask', { w: 80 });
  const pay = s.block([114, 0], 'Pay back', { w: 84 });
  // the night lies over all blocks but one: what the flow knows is safe there
  const NIGHT = 900;
  const shelf = s.block([-26, 128], 'Your database', { w: 118, d: 48, h: 9, back: -12, over: NIGHT });
  const [, first, there] = s.walk([[-220, 0], stay(claim, 0.4), stay(asks, 0.5)], 0.1);
  s.sign(claim, `${kept.sharedState?.amount}`, first! + 0.1, first! + 1.3);
  const [dusk, dawn] = [there! + 0.9, there! + 4.7];

  s.thing([0, 0], '<rect x="-900" y="-300" width="1800" height="2400" class="dusk"/>', new Track({ o: 0 }).to(dusk, 0.9, { o: 1 }).to(dawn, 0.7, { o: 0 }), 'stands', NIGHT);
  const sky = new Track({ o: 0 }).to(dusk + 0.3, 0.8, { o: 1 }).to(dawn, 0.5, { o: 0 });
  s.thing([0, 0], [[-150, -104], [-92, -122], [-30, -96], [38, -120], [96, -98], [150, -116], [186, -70], [-186, -52]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 3 ? 1.1 : 1.7}" fill="#fff"/>`).join(''), sky, 'air', -890);
  s.thing([0, 0], '<g class="moon"><circle r="13"/><circle cx="5" cy="-4" r="10.5" class="bite"/></g>', new Track({ o: 0, x: -170, y: -46 }).to(dusk + 0.2, 0.5, { o: 1 }).to(dusk + 0.2, 1.75, { x: -20, y: -112 }, 'even').to(dusk + 1.95, 1.75, { x: 150, y: -60 }, 'even').to(dawn - 0.1, 0.3, { o: 0 }), 'air', -880);

  const she: readonly [number, number] = [-14, -66];
  const arm = new Track().to(dawn - 0.75, 0.3, { r: -128 }, 'back').to(dawn + 0.9, 0.4, { r: 0 });
  s.thing(she, (follow) => person({ ...OWNER, arm: follow(arm) }), undefined, 'air', -700);
  s.sign([she[0], she[1], 40], kept.pauseData!.question!, there! + 0.25, dawn - 0.85);
  s.sign([she[0], she[1], 40], 'Yes', dawn - 0.6, dawn + 1, 'yes');

  const [away, home] = [[-99, 51], [0, 0]] as const;
  s.sign([-14, 6, 13], `{ amount: ${kept.sharedState!.amount} }`, there! + 0.75, dawn + 0.3, 'json', new Track({ x: home[0], y: home[1] }).to(there! + 1.15, 0.8, { x: away[0], y: away[1] }).to(dawn - 0.45, 0.6, { x: home[0], y: home[1] }));
  shelf.works.push([there! + 1.9, there! + 2.4]);
  const [, , paid] = s.walk([stay(asks, 0.35), [40, 0], stay(pay, 0.6), [212, 0]], dawn + 0.15);
  s.sign(pay, refund!, paid! + 0.1, paid! + 1.4, 'yes');
  return {
    picture: s.done(),
    still: dusk + 2.2,
    lines: [[there! + 0.3, sentence(run, 'pause')], [dawn, sentence(run, 'resume')]],
    lit: [["'Read the claim'", claim.works], ['question:', asks.works], ['scope.approved', [[dawn, dawn + 0.7]]], ["'Pay it back'", pay.works]],
  };
}
