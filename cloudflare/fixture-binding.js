// Each encrypted Worker variable has a 5 KB limit. The pinned public
// developer bundle exceeds this as a single string. Install all four
// pieces in the same update and never log their contents.
export const fixtureNames = ['PLAYGROUND_CERTIFICATE', 'PLAYGROUND_KEY', 'PLAYGROUND_ISSUER', 'PLAYGROUND_ROOT'];
export const validSize = value => typeof value === 'string' && value.length > 0 &&
  new TextEncoder().encode(value).length <= 5000;

export function testBindings({ certificate, key, issuer, root }) {
  const bindings = {
    PLAYGROUND_CERTIFICATE: certificate.raw.toString('base64'),
    PLAYGROUND_KEY: key.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
    PLAYGROUND_ISSUER: issuer.raw.toString('base64'),
    PLAYGROUND_ROOT: root.raw.toString('base64')
  };
  if (!fixtureNames.every(name => validSize(bindings[name]))) throw new Error('Review developer binding sizes.');
  return bindings;
}
