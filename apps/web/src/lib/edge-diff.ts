export interface EdgeDiffResult {
  added: Array<[number, number]>;
  removed: Array<[number, number]>;
  unchanged: Array<[number, number]>;
  addedSet: Set<string>;
  removedPairs: Array<[number, number]>;
  addedCount: number;
  removedCount: number;
}

export function computeEdgeDiff(
  prevRoute: number[] | null,
  currRoute: number[],
  n: number,
): EdgeDiffResult {
  const added: Array<[number, number]> = [];
  const removed: Array<[number, number]> = [];
  const unchanged: Array<[number, number]> = [];
  const addedSet = new Set<string>();

  if (prevRoute === null) {
    let prevNode = 0;
    for (let i = 0; i < currRoute.length; i++) {
      const nextNode = currRoute[i]!;
      unchanged.push([prevNode, nextNode]);
      prevNode = nextNode;
    }

    return {
      added,
      removed,
      unchanged,
      addedSet,
      removedPairs: removed,
      addedCount: 0,
      removedCount: 0,
    };
  }

  const stride = Math.max(1, n + 1);
  const prevKeys = new Set<number>();

  let u = 0;
  for (let i = 0; i < prevRoute.length; i++) {
    const v = prevRoute[i]!;
    prevKeys.add(u * stride + v);
    u = v;
  }

  const currKeys = new Set<number>();
  u = 0;
  for (let i = 0; i < currRoute.length; i++) {
    const v = currRoute[i]!;
    const key = u * stride + v;
    currKeys.add(key);

    if (prevKeys.has(key)) {
      unchanged.push([u, v]);
    } else {
      added.push([u, v]);
      addedSet.add(`${u}->${v}`);
    }
    u = v;
  }

  u = 0;
  for (let i = 0; i < prevRoute.length; i++) {
    const v = prevRoute[i]!;
    const key = u * stride + v;
    if (!currKeys.has(key)) {
      removed.push([u, v]);
    }
    u = v;
  }

  return {
    added,
    removed,
    unchanged,
    addedSet,
    removedPairs: removed,
    addedCount: added.length,
    removedCount: removed.length,
  };
}
