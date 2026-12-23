/** The part of TypeDoc's JSON that the reference reads. TypeDoc reads the code, and nothing here does that again. */
export const SCHEMA = '2.0';

export type Part =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  /** What stands in the round brackets of `[guide](../x.md)`, and of `list[i](x)`. */
  | { kind: 'relative-link'; text: string }
  | { kind: 'inline-tag'; tag: string; text: string; target?: number | string | Foreign };
export interface Tag { tag: string; content: Part[] }
export interface Comment { summary?: Part[]; blockTags?: Tag[]; modifierTags?: string[] }
/** A name of another package, or one of this package that no door hands out. */
export interface Foreign { packageName: string; packagePath: string; qualifiedName: string }

export type Type =
  | { type: 'intrinsic' | 'unknown'; name: string }
  | { type: 'literal'; value: string | number | boolean | null | { value: string; negative: boolean } }
  | { type: 'reference'; name: string; target?: number | Foreign; typeArguments?: Type[]; refersToTypeParameter?: boolean }
  | { type: 'array'; elementType: Type }
  | { type: 'union' | 'intersection'; types: Type[] }
  | { type: 'tuple'; elements?: Type[] }
  | { type: 'namedTupleMember'; name: string; isOptional: boolean; element: Type }
  | { type: 'optional' | 'rest'; elementType: Type }
  | { type: 'typeOperator'; operator: string; target: Type }
  | { type: 'indexedAccess'; objectType: Type; indexType: Type }
  | { type: 'query'; queryType: Type }
  | { type: 'predicate'; name: string; asserts: boolean; targetType?: Type }
  | { type: 'conditional'; checkType: Type; extendsType: Type; trueType: Type; falseType: Type }
  | { type: 'inferred'; name: string; constraint?: Type }
  | { type: 'mapped'; parameter: string; parameterType: Type; templateType: Type; nameType?: Type; readonlyModifier?: '+' | '-'; optionalModifier?: '+' | '-' }
  | { type: 'templateLiteral'; head: string; tail: [Type, string][] }
  | { type: 'reflection'; declaration: Node };

export interface Node {
  id: number;
  name: string;
  kind: number;
  flags?: { isOptional?: boolean; isRest?: boolean; isReadonly?: boolean; isStatic?: boolean; isAbstract?: boolean; isProtected?: boolean; isConst?: boolean };
  comment?: Comment;
  children?: Node[];
  signatures?: Node[];
  indexSignatures?: Node[];
  getSignature?: Node;
  setSignature?: Node;
  parameters?: Node[];
  typeParameters?: Node[];
  varianceModifier?: string;
  type?: Type;
  default?: Type;
  defaultValue?: string;
  extendedTypes?: Type[];
  implementedTypes?: Type[];
  inheritedFrom?: Type;
  sources?: { fileName: string; line: number }[];
  /** Of a re-export: the name that it hands out again. */
  target?: number;
}
export interface Project extends Node { schemaVersion: string; packageName?: string; packageVersion?: string }

export const KIND = {
  module: 2, enum: 8, enumMember: 16, variable: 32, function: 64, class: 128, interface: 256,
  constructor: 512, property: 1024, method: 2048, newSignature: 16384, accessor: 262144, type: 2097152, again: 4194304,
} as const;
