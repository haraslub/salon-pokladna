// One persisted transition per alarm. Only a known request ID is ever
// polled. An uncertain first POST cannot be correlated by EIČ alone.
import { X509Certificate } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { required } from '../../reporting/soap.js';
import { validPeriod } from '../../register/period.js';
import { authorityCall } from './authority.js';
import { unwrap } from './unwrap.js';

export const day = 86400000;
export const renewBefore = 21 * day;
const minute = 60000;

export function expiry(pair) {
  return Date.parse(new X509Certificate(Buffer.from(pair.cert, 'base64')).validTo);
}

export function idle(pair) {
  return { pair, phase: 'idle', due: expiry(pair) - renewBefore, failures: 0 };
}

export function renewalNotice(state, now, automatic) {
  if (state.phase === 'uncertain' || state.phase === 'review' || state.failures ||
    (state.phase !== 'idle' && now - state.started > day)) return 'renewal';
  if (expiry(state.pair) - now <= (automatic ? 14 : 30) * day) return 'expiry';
  return null;
}

// save() writes an authenticated, encrypted snapshot and does not resolve
// until it is durable. No downloaded envelope, password or JWT is retained.
export async function renew(state, { stage, automatic, now, save, validate, call = authorityCall }) {
  if (stage !== 'live' || !automatic || !validPeriod(stage, now()) || now() < state.due ||
    ['review', 'uncertain'].includes(state.phase)) return;
  const { phase, pair, id } = state;
  const review = () => save({ ...state, phase: 'review' });
  const retry = () => save({ ...state, failures: state.failures + 1,
    due: now() + Math.min(360, 2 ** Math.min(9, state.failures)) * minute });
  const step = (phase, delay = 1000) => save({ ...state, phase, due: now() + delay, failures: 0 });
  if (now() >= expiry(pair)) return review();
  if (phase === 'idle') {
    try { await validate(pair); } catch { return retry(); }
    const intent = { ...state, phase: 'uncertain', started: now() };
    await save(intent);
    // Even a process death between this call and the next durable write
    // must not create another request on recovery.
    let result;
    try { result = await call(pair, 'renew', null, now()); } catch { return; }
    return save({ ...intent, phase: 'poll', id: result.id, due: now() + 2000, failures: 0 });
  }
  required(id);
  const authorizer = state.previous ?? pair;
  if (now() >= expiry(authorizer)) return review();
  try { await validate(authorizer); } catch { return retry(); }
  if (phase === 'poll' || phase === 'verify') {
    let reply;
    try { reply = await call(authorizer, 'status', id, now()); } catch { return retry(); }
    if (reply.state === 'REJECTED') return review();
    if (phase === 'verify') {
      if (reply.state === 'FINISHED') return save(idle(pair));
      if (reply.state === 'DELIVERING') return step('ack', minute);
      return review();
    }
    if (reply.state === 'INPROCESS') return step('poll', reply.seconds * 1000);
    if (['ISSUED', 'DELIVERING'].includes(reply.state)) return step('claim');
    return review();
  }
  if (phase === 'claim') {
    let reply;
    try { reply = await call(pair, 'claim-download', id, now()); } catch { return retry(); }
    let next;
    try {
      next = unwrap(reply);
      required(next.cert !== pair.cert && next.key !== pair.key && expiry(next) > expiry(pair) &&
        expiry(next) > now() + renewBefore);
    } catch { return review(); }
    // Same taxpayer, key pair, pinned issuer, policy, usage and current
    // revocation lists. A transient list outage must leave the old key active.
    try { await validate(next); } catch { return state.failures >= 5 ? review() : retry(); }
    return save({ ...state, phase: 'ack', pair: next, previous: pair, failures: 0, due: now() + 1000 });
  }
  required(phase === 'ack' && state.previous);
  // Acknowledge only from a new invocation that has successfully read
  // the persisted replacement, never from the download's response.
  try { await validate(pair); } catch { return retry(); }
  await save({ ...state, phase: 'verify', due: now() + minute });
  try { await call(authorizer, 'ack-download', id, now()); } catch { return; }
  return save(idle(pair));
}
