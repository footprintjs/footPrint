// #region code
import { flowChart } from 'footprintjs';

const chart = flowChart<{ price: number }>('Look up the price', (scope) => {
  const { item } = scope.$getArgs<{ item: string }>();
  scope.price = item === 'lamp' ? 149 : 20;
}, 'price', { description: 'Find what the item costs' })
  .contract({
    input: {
      type: 'object',
      properties: { item: { type: 'string' } },
      required: ['item'],
    },
    mapper: ({ price }) => ({ price }),
  })
  .build();

const tool = chart.toMCPTool(); // what the AI reads
const { output } = await chart.run({ input: { item: 'lamp' } }); // when it calls
// #endregion
import { asCode } from './as-code.ts';

export const answer = { title: 'What the AI gets', lines: [`name         ${tool.name}`, ...tool.description.split('\n').filter(Boolean).map((line, i) => `${(i ? '' : 'description').padEnd(12)} ${line}`), `inputSchema  ${asCode(tool.inputSchema)}`, '', `its answer   ${asCode(output)}`] };
/** For the picture. */
export { output, tool };
