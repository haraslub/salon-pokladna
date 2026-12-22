import { receiveHelp } from './support.js';
import { AwaitingRecord, Conflict, InvalidSale } from './ledger.js';

export const bodyLimit = 1024;
const invalid = status => ({ status, body: { error: 'Request declined' } });

export function canWrite(headers, origin) {
  return headers.get('origin') === origin && headers.get('x-salon') === 'playground-v1' &&
    headers.get('content-type') === 'application/json';
}

export async function action(ledger, path, text) {
  if (!['/api/report', '/api/help', '/api/restore-check'].includes(path)) return invalid(404);
  if (text.length > bodyLimit) return invalid(413);
  let input;
  try { input = JSON.parse(text); } catch { return invalid(400); }
  if (path === '/api/help') return receiveHelp(ledger, input);
  try {
    if (path === '/api/restore-check') return { status: 200, body: ledger.checkBackup(input) };
    return { status: 200, body: await ledger.submit(input) };
  } catch (error) {
    if (error instanceof AwaitingRecord) return invalid(425);
    if (error instanceof Conflict) return invalid(409);
    if (error instanceof InvalidSale) return invalid(422);
    throw error;
  }
}
