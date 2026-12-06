import type { WorkerRequest } from '@/types';
import { createEngineWorkerHandler } from './requestHandler';

const workerScope = self as unknown as DedicatedWorkerGlobalScope;
const handler = createEngineWorkerHandler();

workerScope.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const response = handler.handle(event.data);
  workerScope.postMessage(response);
});
