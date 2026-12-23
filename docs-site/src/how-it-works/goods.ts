/** What can go in the basket. The run of the film has the first two. */
export const GOODS = [
  { name: 'Cap', price: 99, first: true },
  { name: 'Socks', price: 50, first: true },
  { name: 'Mug', price: 12, first: false },
] as const;
export const FILM_PRICES = GOODS.filter(({ first }) => first).map(({ price }) => price);
