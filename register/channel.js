import { randomUUID } from 'node:crypto';
import { required, dataXml, signBody } from '../reporting/soap.js';
import { decodeReply } from '../reporting/response.js';
import { postXml } from '../reporting/transport.js';
import { publicAuthorities, signingKey, receiptSigner, current } from './certificates.js';
import { revocationLists } from './lists.js';
import { validPeriod, validRegister } from './period.js';

const endpoint = 'https://trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4';

// Constructed exclusively by the dedicated register service or the
// owner-side format check. No fixture, URL or XML comes from the phone.
export function registerChannel(config, material, now = Date.now) {
  const { eic, unit, register, stage } = config;
  required(validRegister(stage, register) && typeof unit === 'string' && /^[1-9]\d{0,8}$/.test(unit));
  const trust = publicAuthorities(material, now());
  const { cert, key } = signingKey(material, trust.cashIssuer, eic, now());
  const refresh = revocationLists(trust);
  const expires = Math.min(...[cert, ...Object.values(trust)].map(item => Date.parse(item.validTo)));
  function usable() {
    return current(cert, now()) && Object.values(trust).every(item => current(item, now()));
  }
  async function ready() {
    const lists = await refresh(now());
    required(usable() && lists.until > now());
    lists.checkCash(cert);
    return lists;
  }

  async function transmit(sale, attempt) {
    required(sale.register === register && validPeriod(stage, sale.at) && validPeriod(stage, attempt.sent));
    const lists = await ready();
    required(validPeriod(stage, now()));
    const body = signBody(dataXml(sale, attempt, eic, unit), cert, key);
    const { xml, trace } = await postXml(endpoint, body);
    const reply = decodeReply(xml, attempt, token => {
      const signer = receiptSigner(token, trust.replyIssuer, now());
      lists.checkReply(signer);
      return signer;
    });
    return { ...reply, trace };
  }
  return {
    expires, certificateExpiry: Date.parse(cert.validTo), usable, ready,
    send(sale, attempt) {
      required(attempt.check === false);
      return transmit(sale, attempt);
    },
    // Never routed through the sales API. The only possible request here
    // has overeni=true and the response can never be an accepted sale.
    async checkFormat() {
      const at = now();
      const reply = await transmit({ register, sequence: 1, cents: 100, at },
        { id: randomUUID(), sent: at, first: true, check: true });
      required(reply.status === 'checked' && !reply.warnings.length);
      return true;
    }
  };
}
