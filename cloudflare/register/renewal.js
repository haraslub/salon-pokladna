// One persisted transition per alarm. Only a known request ID is ever
// polled. An uncertain first POST cannot be correlated by EIČ alone.
import { X509Certificate } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { required } from '../../reporting/soap.js';
import { validPeriod } from '../../register/period.js';
import { Revoked } from '../../register/lists.js';
import { authorityCall, AuthorityDelay, identifier } from './authority.js';
import { unwrap } from './unwrap.js';

export const day = 86400000;
export const renewBefore = 21 * day;
const minute = 60000;

export function expiry(pair) {
  return Date.parse(new X509Certificate(Buffer.from(pair.cert, 'base64')).validTo);
}

export class InvalidRenewalCheckpoint extends Error {}

// Decode before using any saved key or choosing an external operation.
// Untagged snapshots have the same phases. Never turn an unknown phase or
// a missing request ID into a new certificate request.
export function renewalCheckpoint(state) {
  const check = valid => { if (!valid) throw new InvalidRenewalCheckpoint(); };
  const hasPair = value => typeof value?.key === 'string' && value.key.length > 0 &&
    typeof value.cert === 'string' && value.cert.length > 0;
  const { phase, format, pair, previous, id, started, due, failures } = state ?? {};
  check(format === undefined || format === 1);
  check(hasPair(pair) && Number.isSafeInteger(due) && Number.isSafeInteger(failures) && failures >= 0);
  if (id !== undefined) check(typeof id === 'string' && identifier.test(id));
  if (previous !== undefined) check(hasPair(previous));
  // A review can retain evidence from any phase, but can never run.
  if (phase !== 'review') {
    const request = ['poll', 'claim', 'ack', 'verify'].includes(phase);
    check(request || phase === 'idle' || phase === 'uncertain');
    check(phase === 'idle' ? started === undefined : Number.isSafeInteger(started));
    check(request === (id !== undefined));
    check((phase === 'ack' || phase === 'verify') === (previous !== undefined));
  }
  return { ...state, format: 1 };
}

export function idle(pair) {
  return { format: 1, pair, phase: 'idle', due: expiry(pair) - renewBefore, failures: 0 };
}

export function canRenew(state, automatic) {
  return automatic && ['idle', 'poll', 'claim', 'ack', 'verify'].includes(state.phase);
}

export function renewalNotice(state, now, automatic) {
  if (state.phase === 'uncertain' || state.phase === 'review' ||
    (automatic ? state.failures : state.phase !== 'idle') ||
    (state.phase !== 'idle' && now - state.started > day)) return 'renewal';
  if (expiry(state.pair) - now <= (automatic ? 14 : 30) * day) return 'expiry';
  return null;
}

// save() writes an authenticated, encrypted snapshot and does not resolve
// until it is durable. No downloaded envelope, password or JWT is retained.
export async function renew(state, { stage, automatic, now, save, validate, call = authorityCall }) {
  if (stage !== 'live' || !canRenew(state, automatic) || !validPeriod(stage, now()) || now() < state.due) return;
  const { phase, pair, id } = state;
  const authorizer = state.previous ?? pair;
  const review = () => save({ ...state, phase: 'review' });
  const backoff = Math.min(360, 2 ** Math.min(9, state.failures)) * minute;
  const retry = (error, next = phase) => {
    if (error instanceof Revoked) return review();
    const requested = error instanceof AuthorityDelay ? error.seconds * 1000 : 0;
    const due = now() + Math.max(backoff, requested);
    if (!Number.isSafeInteger(due) || due >= expiry(authorizer)) return review();
    return save({ ...state, phase: next, failures: state.failures + 1, due });
  };
  const step = (phase, delay = 1000) => {
    const due = now() + delay;
    if (!Number.isSafeInteger(due) || due >= expiry(authorizer)) return review();
    return save({ ...state, phase, due, failures: 0 });
  };
  if (now() >= expiry(pair)) return review();
  if (phase === 'idle') {
    try { await validate(pair); } catch (error) { return retry(error); }
    const intent = { ...state, phase: 'uncertain', started: now() };
    await save(intent);
    // Even a process death between this call and the next durable write
    // must not create another request on recovery.
    let result;
    try { result = await call(pair, 'renew', null, now()); } catch { return; }
    return save({ ...intent, phase: 'poll', id: result.id, due: now() + 2000, failures: 0 });
  }
  required(id);
  if (now() >= expiry(authorizer)) return review();
  try { await validate(authorizer); } catch (error) { return retry(error); }
  if (phase === 'poll' || phase === 'verify') {
    let reply;
    try { reply = await call(authorizer, 'status', id, now()); } catch (error) { return retry(error); }
    if (reply.state === 'REJECTED') return review();
    if (phase === 'verify') {
      if (reply.state === 'FINISHED') return save(idle(pair));
      if (reply.state === 'DELIVERING') return save({ ...state, phase: 'ack', due: now() + minute });
      return review();
    }
    if (reply.state === 'INPROCESS') return step('poll', reply.seconds * 1000);
    if (['ISSUED', 'DELIVERING'].includes(reply.state)) return step('claim');
    return review();
  }
  if (phase === 'claim') {
    let reply;
    try { reply = await call(pair, 'claim-download', id, now()); } catch (error) { return retry(error); }
    let next;
    try {
      next = unwrap(reply);
      required(next.cert !== pair.cert && next.key !== pair.key && expiry(next) > expiry(pair) &&
        expiry(next) > now() + renewBefore);
    } catch { return review(); }
    // Same taxpayer, key pair, pinned issuer, policy, usage and current
    // revocation lists. A transient list outage must leave the old key active.
    try { await validate(next); } catch (error) { return state.failures >= 5 ? review() : retry(error); }
    return save({ ...state, phase: 'ack', pair: next, previous: pair, failures: 0, due: now() + 1000 });
  }
  required(phase === 'ack' && state.previous);
  // Acknowledge only from a new invocation that has successfully read
  // the persisted replacement, never from the download's response.
  try { await validate(pair); } catch (error) { return retry(error); }
  // Persist the next status check before the POST. A successful status
  // poll alone must not reset the backoff for a failing acknowledgement.
  await save({ ...state, phase: 'verify', failures: state.failures + 1, due: now() + backoff });
  try { await call(authorizer, 'ack-download', id, now()); }
  catch (error) {
    if (error instanceof AuthorityDelay) return retry(error, 'verify');
    return;
  }
  return save(idle(pair));
}
