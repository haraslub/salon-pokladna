// SHA-256 of DER, obtained separately from the published EET and I.CA
// authorities. Neither an uploaded PKCS#12 nor a SOAP reply can add trust.
const eet = 'https://eet.gov.cz/assets/cs/cmsmedia/pro-vyvojare/';
const ica = 'https://www.ica.cz/sites/default/files/download/2025/';
const crl = 'https://ca.caeet.gov.cz/crldp/';
// I.CA publishes its signed, public lists by HTTP. No key, serial, cookie
// or query is ever sent. Verify the signed bytes and dates before use.
const icaList = 'http://qcrldp1.ica.cz/';
export const authorities = {
  cashRoot: {
    url: eet + 'ca_eet-root_prod.pem', list: crl + 'rcaeet.crl',
    hash: '639554d87815d6893eca4419ec25e8c919984a3d89e92f144cecaeb611197a2f'
  },
  cashIssuer: {
    url: eet + 'ca_eet-sub_prod.pem', list: crl + 'subca_2026.crl',
    hash: '9f54d1fe6df6869d3565e15b86c4eb2d9b93b558420ea1a046f1bc85bc884ae0'
  },
  replyRoot: {
    url: ica + 'rca22_rsa.der', list: icaList + 'rca22_rsa.crl',
    hash: 'd279c01a12e8dd9a6230e459faa447ceb336998477338c2ee4135c96737418eb'
  },
  replyIssuer: {
    url: ica + 'pca22_rsa.der', list: icaList + 'pca22_rsa.crl',
    hash: 'df5baf6d7e1a7d14e9911c5b8c676ec6ebcad9354a74f4ac7314e133e07a94de'
  }
};
