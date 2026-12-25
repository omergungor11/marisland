/** Worker entry (TASK-706): a seed in, its `WorldData` out, the typed arrays moved, not copied. */
import { generateWorld } from '../world/index.ts';
import { transferList } from './transfer.ts';

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<number>) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
};

scope.onmessage = (e) => {
  const world = generateWorld(e.data, { now: () => performance.now() });
  scope.postMessage(world, transferList(world));
};
