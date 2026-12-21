/** What can go in the basket of the live part. The film's run has the first two. */
export const GOODS = [
  { name: 'Cap', price: 99, inFilm: true },
  { name: 'Socks', price: 50, inFilm: true },
  { name: 'Mug', price: 12, inFilm: false },
] as const;
export const FILM_PRICES = GOODS.filter(({ inFilm }) => inFilm).map(({ price }) => price);
