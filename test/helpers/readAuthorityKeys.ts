interface ParentKeys {
  readonly contextProto: readonly string[];
  readonly facadeProto: readonly string[];
  readonly mainExports: readonly string[];
}

/** Apply only the intentional additions to the unchanged historical layout fixture. */
export function expectedReadAuthorityKeys(parent: ParentKeys) {
  return {
    ...parent,
    contextProto: [
      ...parent.contextProto,
      'declaredInvocationOpen',
      'endDeclaredAttemptInvocation',
      // `catchError` asks whether an earlier pass left an error under its key (`handlers/keptError.ts`).
      'peek',
      // A mount whose result cannot be stored keeps what its mappers read (`handlers/mount/output.ts`).
      'takeBackWrites',
      'useDeclaredWrites',
    ].sort(),
    facadeProto: [...parent.facadeProto, 'declaredFailureOwner'].sort(),
    mainExports: [
      ...parent.mainExports,
      'readKeysOf',
      'describeChart',
      'listMounts',
      'decideFromFacts',
      'decisionRecord',
      'derive',
      'ref',
      'fixedRecord',
      // A step does not accept the answer it was resumed with (`pause/refuseAnswer.ts`).
      'refuseAnswer',
    ].sort(),
  };
}
