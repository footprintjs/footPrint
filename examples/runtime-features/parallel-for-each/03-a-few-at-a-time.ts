/**
 * parallelForEach — a few branches at a time
 *
 * A service often accepts only so many calls at once. `concurrency` is how many
 * branches run at the same time. The next branch starts when one has ended.
 *
 * It is not `maxBranches`:
 *
 *   - `maxBranches` = how many branches run AT ALL. Items past it do not run.
 *   - `concurrency` = how many of them run AT ONCE. Every one of them runs.
 *
 * The branches start in ITEMS order, and `into[i]` is still branch `i`'s
 * result. With `failFast: true` the first failure also stops the branches that
 * have not started: they never begin.
 *
 * Run: npx tsx examples/runtime-features/parallel-for-each/03-a-few-at-a-time.ts
 */

import { flowChart, FlowChartExecutor } from 'footprintjs';

interface State {
  cities: string[];
  weather: Array<{ report?: string }>;
  [key: string]: unknown;
}

interface CityState {
  item: string;
  report?: string;
  [key: string]: unknown;
}

/** A pretend weather service that notes how many calls it has at once. */
const service = {
  open: 0,
  most: 0,
  async ask(city: string): Promise<string> {
    service.open += 1;
    service.most = Math.max(service.most, service.open);
    await new Promise((resolve) => setTimeout(resolve, 5));
    service.open -= 1;
    return `${city}: sunny`;
  },
};

const askWeather = flowChart<CityState>(
  'Ask',
  async (scope) => {
    scope.report = await service.ask(scope.item);
  },
  'ask',
).build();

const buildChart = (concurrency?: number) =>
  flowChart<State>(
    'List cities',
    (scope) => {
      scope.cities = ['Lima', 'Oslo', 'Cairo', 'Quito', 'Seoul', 'Dakar'];
    },
    'list-cities',
  )
    .addParallelForEach('Ask for each city', 'ask-each', {
      items: (scope) => scope.cities,
      branch: () => askWeather,
      maxBranches: 20,
      into: 'weather',
      concurrency,
    })
    .build();

(async () => {
  for (const concurrency of [undefined, 2]) {
    service.most = 0;
    const executor = new FlowChartExecutor(buildChart(concurrency));
    await executor.run();
    const { weather } = executor.getSnapshot().sharedState as unknown as State;
    console.log(`\nconcurrency: ${concurrency ?? 'not set'}`);
    console.log('  most calls at once:', service.most);
    console.log('  answers, in the order of the cities:', weather.map((city) => city.report).join(', '));
  }
})();
