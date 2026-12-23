/** A type or a signature as TypeScript, in words that can carry a link. */
import { group, join, line, list, nest, type Doc } from './print.ts';
import type { Foreign, Node, Type } from './typedoc.ts';
import { KIND } from './typedoc.ts';

/** The address behind a name: a page of this reference, or one of another library. */
export type LinkOf = (target: number | Foreign) => string | undefined;

const isFunction = (type: Type) => type.type === 'reflection' && !!type.declaration.signatures?.length && !type.declaration.children?.length;
/** Which types need brackets around them, by where they stand. */
const LOOSE = {
  array: (type: Type) => ['union', 'intersection', 'typeOperator', 'query', 'conditional', 'inferred'].includes(type.type) || isFunction(type),
  union: (type: Type) => type.type === 'conditional' || isFunction(type),
  intersection: (type: Type) => ['union', 'conditional'].includes(type.type) || isFunction(type),
  operator: (type: Type) => ['union', 'intersection', 'conditional'].includes(type.type) || isFunction(type),
};

const isWord = (name: string) => /^[\p{ID_Start}$_][\p{ID_Continue}$]*$/u.test(name) || name.startsWith('[');
const nameOf = (name: string) => (isWord(name) ? name : JSON.stringify(name));

export function typeWriter(linkOf: LinkOf) {
  const inBrackets = (type: Type, where: keyof typeof LOOSE): Doc => (LOOSE[where](type) ? ['(', of(type), ')'] : of(type));

  function of(type: Type): Doc {
    switch (type.type) {
      case 'intrinsic': case 'unknown': return type.name;
      case 'literal': {
        const { value } = type;
        if (typeof value === 'string') return { text: `'${JSON.stringify(value).slice(1, -1).replaceAll('\\"', '"').replaceAll("'", "\\'")}'`, as: 'string' };
        return value && typeof value === 'object' ? `${value.negative ? '-' : ''}${value.value}n` : String(value);
      }
      case 'reference': {
        const to = type.refersToTypeParameter || type.target === undefined ? undefined : linkOf(type.target);
        const name: Doc = { text: type.name, ...(to ? { to } : {}), ...(type.refersToTypeParameter ? { as: 'part' as const } : {}) };
        return type.typeArguments?.length ? [name, group(['<', nest([line(), ...join(type.typeArguments.map(of), [',', line(' ')])]), line(), '>'])] : name;
      }
      case 'array': return [inBrackets(type.elementType, 'array'), '[]'];
      case 'union': return group(nest([line('', { after: '| ' }), ...join(type.types.map((one) => inBrackets(one, 'union')), line(' | ', { after: '| ' }))]));
      case 'intersection': return group(nest(join(type.types.map((one) => inBrackets(one, 'intersection')), line(' & ', { after: '& ' }))));
      case 'tuple': return list('[', (type.elements ?? []).map(of), ']');
      case 'namedTupleMember': return [type.name, type.isOptional ? '?: ' : ': ', of(type.element)];
      case 'optional': return [inBrackets(type.elementType, 'array'), '?'];
      case 'rest': return ['...', inBrackets(type.elementType, 'array')];
      case 'typeOperator': return [type.operator, ' ', inBrackets(type.target, 'operator')];
      case 'indexedAccess': return [inBrackets(type.objectType, 'array'), '[', of(type.indexType), ']'];
      case 'query': return ['typeof ', of(type.queryType)];
      case 'predicate': return [type.asserts ? 'asserts ' : '', type.name, ...(type.targetType ? [' is ', of(type.targetType)] : [])];
      case 'conditional':
        return group([inBrackets(type.checkType, 'union'), ' extends ', inBrackets(type.extendsType, 'union'), nest([line(' ? ', { after: '? ' }), of(type.trueType), line(' : ', { after: ': ' }), of(type.falseType)])]);
      case 'inferred': return ['infer ', type.name, ...(type.constraint ? [' extends ', of(type.constraint)] : [])];
      case 'mapped': {
        const [sign, optional] = [type.readonlyModifier, type.optionalModifier];
        return list('{', [[sign ? `${sign === '-' ? '-' : ''}readonly ` : '', '[', type.parameter, ' in ', of(type.parameterType), ...(type.nameType ? [' as ', of(type.nameType)] : []), ']', optional ? `${optional === '-' ? '-' : ''}?` : '', ': ', of(type.templateType)]], '}', { flat: ' ', between: ';' });
      }
      case 'templateLiteral': return ['`', type.head, ...type.tail.flatMap(([one, text]): Doc[] => ['${', of(one), '}', text]), '`'];
      case 'reflection': return declaration(type.declaration);
      default: throw new Error(`No text for a type of the kind ${(type as Type).type}.`);
    }
  }

  /** `{ a: string }`, or `(a: string) => void`. */
  function declaration(node: Node): Doc {
    const { children = [], signatures = [], indexSignatures = [] } = node;
    if (signatures.length === 1 && !children.length && !indexSignatures.length) return signature(signatures[0]!, { arrow: true });
    return list('{', [...signatures.map((one) => signature(one)), ...indexSignatures.map(index), ...children.map(member)], '}', { flat: ' ', between: ';' });
  }
  const index = (node: Node): Doc => ['[', ...join((node.parameters ?? []).map((one) => [one.name, ': ', of(one.type!)]), ', '), ']: ', of(node.type!)];
  function member(node: Node): Doc {
    const flags = node.flags ?? {};
    const name = nameOf(node.name);
    if (node.kind === KIND.method) return node.signatures!.map((one) => signature(one, { name: name + (flags.isOptional ? '?' : '') }));
    const type = node.type ?? node.getSignature?.type;
    return [flags.isReadonly ? 'readonly ' : '', name, flags.isOptional ? '?' : '', type ? [': ', of(type)] : ''];
  }

  const parts = (node: Node): Doc =>
    node.typeParameters?.length
      ? list('<', node.typeParameters.map((one): Doc => [{ text: one.name, as: 'part' }, one.type ? [' extends ', of(one.type)] : '', one.default ? [' = ', of(one.default)] : '']), '>')
      : '';
  function signature(node: Node, { name = '', arrow = false } = {}): Doc {
    const given = (node.parameters ?? []).map((one): Doc => {
      const { isRest, isOptional } = one.flags ?? {};
      return [isRest ? '...' : '', nameOf(one.name === '__namedParameters' ? 'options' : one.name), isOptional || one.defaultValue !== undefined ? '?' : '', ': ', one.type ? of(one.type) : 'unknown'];
    });
    return [name ? { text: name, as: 'name' } : '', parts(node), list('(', given, ')'), arrow ? ' => ' : ': ', node.type ? of(node.type) : 'void'];
  }

  /** The head of a class or an interface: its parts and what it builds on. */
  const head = (word: string, node: Node): Doc =>
    group([{ text: word, as: 'key' }, ' ', { text: node.name, as: 'name' }, parts(node), ...(node.extendedTypes?.length ? [nest([line(' '), { text: 'extends', as: 'key' }, ' ', ...join(node.extendedTypes.map(of), ', ')])] : [])]);

  return { of, signature, member, parts, head };
}
export type TypeWriter = ReturnType<typeof typeWriter>;
