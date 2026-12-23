import { required, signedRequest } from './soap.js';

// Only this published developer URL is allowed. No redirects, overrides,
// custom TLS options, caller-supplied payloads or production certificate.
const endpoint = 'https://pg.trzbyeet.gov.cz/eet/services/EETServiceSOAP/v4';
export const timeoutMs = 8000;

export async function exchange(sale, attempt, credentials) {
  const body = signedRequest(sale, attempt, credentials);
  return postXml(endpoint, body);
}

export async function postXml(url, body) {
  const response = await fetch(url, {
    method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      SOAPAction: '"http://fs.gov.cz/eet/OdeslaniTrzby"'
    },
    body
  });
  if (!response.ok || !/^text\/xml\b/i.test(response.headers.get('content-type'))) {
    await response.body?.cancel();
    throw new Error('Unexpected reporting response');
  }
  const trace = response.headers.get('x-global-transaction-id');
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    required((size += chunk.length) <= 32768);
    chunks.push(chunk);
  }
  return { xml: new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
    trace: trace && /^[\x21-\x7e]{1,64}$/.test(trace) ? trace : null };
}
