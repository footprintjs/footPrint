/** What can go in the basket. The order of the story has the first two. */
export const GOODS = [
  { name: 'Cap', price: 60, first: true },
  { name: 'Socks', price: 40, first: true },
  { name: 'Mug', price: 12, first: false },
] as const;
