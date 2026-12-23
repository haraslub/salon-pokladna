import { sandbox } from './sandbox.js';
import { activation } from '../../register/settings.js';

export const administrator = 'manager@example.invalid';
export async function managed(stage = 'rehearsal', options = {}) {
  const suite = await sandbox({ ...options, stage });
  const { env, mf, origin } = suite;
  const REGISTER = JSON.stringify({ ...JSON.parse(env.REGISTER), administrator });
  await suite.change({ REGISTER, SALON_GATE: activation({ ...env, REGISTER }) });
  const manager = { 'cf-access-jwt-assertion': await suite.assertion({ email: administrator }) };
  const admin = (name, body = {}, extra) => mf.dispatchFetch(origin + '/admin/api/' + name,
    { method: 'POST', headers: { ...manager, 'x-salon': 'admin-v1', origin, 'content-type': 'application/json', ...extra },
      body: JSON.stringify(body) });
  return { ...suite, manager, admin };
}
