import { exchange } from './transport.js';
import { readReply } from './response.js';

// A reply of unknown origin or meaning must never switch a sale to "accepted".
export function playgroundChannel(credentials) {
  return async (sale, attempt) => {
    const { xml, trace } = await exchange(sale, attempt, credentials);
    const reply = readReply(xml, attempt, credentials);
    return { ...reply, trace };
  };
}
