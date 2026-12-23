/** All names of a library: which door hands out each one, and the address of its page. */
import { KIND, SCHEMA, type Node, type Project } from './typedoc.ts';
import { outline } from './outline.ts';

/** The folder of a kind is a part of the address, because `FlowChart` and `flowChart` are two names, and a disk may take them for one. */
const KINDS = {
  [KIND.function]: ['functions', 'Function'],
  [KIND.class]: ['classes', 'Class'],
  [KIND.interface]: ['interfaces', 'Type'],
  [KIND.type]: ['types', 'Type'],
  [KIND.enum]: ['enums', 'Type'],
  [KIND.variable]: ['variables', 'Value'],
} as const;
export type Label = (typeof KINDS)[keyof typeof KINDS][1];

export interface Entry { node: Node; name: string; title: string; door: string; folder: string; label: Label; at: string }
export interface Door { node: Node; name: string; at: string; entries: Entry[]; again: Entry[] }
/** A page, and the place on it. */
export interface Place { entry: Entry; anchor?: string }
export interface Book { name: string; version?: string; doors: Door[]; entries: Entry[]; place(id: number): Place | undefined }

export function readBook(project: Project): Book {
  if (project.schemaVersion !== SCHEMA) throw new Error(`TypeDoc's JSON has schema ${project.schemaVersion}, and the reference reads ${SCHEMA}.`);
  const doors: Door[] = (project.children ?? []).map((node) => {
    if (node.kind !== KIND.module) throw new Error(`${node.name} is not in a module. Give TypeDoc more than one entry point.`);
    return { node, name: node.name, at: node.name, entries: [], again: [] };
  });
  const byId = new Map<number, Entry>();
  const taken = new Map<string, string>();
  for (const door of doors) {
    for (const node of door.node.children ?? []) {
      if (node.kind === KIND.again) continue;
      const kind = KINDS[node.kind as keyof typeof KINDS];
      if (!kind) throw new Error(`${door.name} hands out ${node.name}, and the reference has no page for its kind (${node.kind}).`);
      const [folder, label] = kind;
      const entry: Entry = { node, name: node.name, title: label === 'Function' ? `${node.name}()` : node.name, door: door.name, folder, label, at: `${door.at}/${folder}/${node.name}` };
      const other = taken.get(entry.at.toLowerCase());
      if (other) throw new Error(`${entry.at} and ${other} have the same address.`);
      taken.set(entry.at.toLowerCase(), entry.at);
      door.entries.push(entry);
      byId.set(node.id, entry);
    }
  }
  for (const door of doors)
    for (const { kind, target, name } of door.node.children ?? []) {
      if (kind !== KIND.again) continue;
      const entry = byId.get(target!);
      if (!entry) throw new Error(`${door.name} hands out ${name} again, and no door has it first.`);
      door.again.push(entry);
    }
  const entries = doors.flatMap((door) => door.entries);
  const members = new Map<number, Place>();
  for (const entry of entries) {
    const inside = (node: Node, place: Place) => {
      if (!byId.has(node.id) && !members.has(node.id)) members.set(node.id, place);
      for (const list of [node.children, node.signatures, node.parameters, node.typeParameters]) for (const child of list ?? []) inside(child, place);
      if (node.getSignature) inside(node.getSignature, place);
      if (node.type?.type === 'reflection') inside(node.type.declaration, place);
    };
    for (const { member, anchor } of outline(entry.node)) if (member) inside(member, { entry, anchor });
    inside(entry.node, { entry });
  }
  return {
    name: project.name, version: project.packageVersion, doors, entries,
    place: (id) => (byId.has(id) ? { entry: byId.get(id)! } : members.get(id)),
  };
}
