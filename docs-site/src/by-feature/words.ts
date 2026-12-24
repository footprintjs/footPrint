/** A type in one or two words, for a card. The page of the name has the type itself. */
import type { Book } from '../reference/core/book.ts';
import { calls, members } from '../reference/core/outline.ts';
import { typeOf } from '../reference/core/type.ts';
import type { Node, Type } from '../reference/core/typedoc.ts';

const isNothing = (type: Type) => type.type === 'intrinsic' && type.name === 'undefined';
/** So many values can stand in a line. */
const FEW = 4;

/** `letters`: the type parameters that the type may name, such as the `T` of `<T extends object>`. */
export function words(type: Type | undefined, book: Book, letters: readonly Node[] = []): string {
  if (!type) return '';
  switch (type.type) {
    case 'intrinsic': return type.name === 'any' || type.name === 'unknown' ? 'any value' : type.name;
    case 'literal': return typeof type.value === 'string' ? `'${type.value}'` : String(type.value);
    case 'array': return `list of ${words(type.elementType, book, letters)}`;
    case 'typeOperator': return words(type.target, book, letters);
    case 'reflection': return type.declaration.signatures?.length ? 'function' : 'object';
    case 'union': {
      const all = [...new Set(type.types.filter((one) => !isNothing(one)).map((one) => words(one, book, letters)))];
      const both = all.includes('true') && all.includes('false');
      return [...all.filter((one) => !both || !['true', 'false'].includes(one)), ...(both ? ['boolean'] : [])].join(' or ');
    }
    case 'reference': {
      const [inside] = type.typeArguments ?? [];
      if (type.refersToTypeParameter) return words(letters.find(({ name }) => name === type.name)?.type, book) || 'any value';
      if (type.name === 'ReadonlyArray') return `list of ${words(inside, book, letters)}`;
      if (['Readonly', 'NonNullable'].includes(type.name)) return words(inside, book, letters);
      if (type.name === 'Extract') return words(type.typeArguments?.at(-1), book, letters);
      if (['Pick', 'Omit', 'Partial', 'Record'].includes(type.name)) return 'object';
      const place = typeof type.target === 'number' ? book.place(type.target) : undefined;
      const node = place && !place.anchor ? place.entry.node : undefined;
      if (node && calls(node).length) return 'function';
      // The name of a type tells a beginner nothing when it stands for a few others. Then their names are the better words.
      if (node?.type?.type === 'union' && node.type.types.length <= FEW) return words(node.type, book);
      return type.name;
    }
    case 'indexedAccess': {
      const { objectType: of, indexType: at } = type;
      const place = of.type === 'reference' && typeof of.target === 'number' ? book.place(of.target) : undefined;
      const field = place && at.type === 'literal' ? members(place.entry.node).find(({ name }) => name === at.value) : undefined;
      return field ? words(typeOf(field), book) : 'object';
    }
    default: return 'object';
  }
}
