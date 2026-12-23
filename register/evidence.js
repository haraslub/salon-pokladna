// The phone must only offer files the offline owner tool can open.
export const MAX_ARCHIVE_BYTES = 96 * 1024 * 1024;

// The phone, journal and offline backup reader apply the same checks to
// stored results. Only the reporting channel verifies a signed reply.
export function validResult(register, sequence, result) {
  if (result?.register !== register || result.sequence !== sequence ||
      !['blocked', 'waiting', 'sending', 'accepted', 'rejected', 'retry', 'review'].includes(result.status) ||
      !Number.isSafeInteger(result.attempts) || result.attempts < 0 ||
      !Array.isArray(result.warnings) || result.warnings.length > 10 ||
      !result.warnings.every(n => Number.isSafeInteger(n) && n > 0 && n < 1000)) return false;
  if (result.status === 'review') return result.attempts > 0 && result.code == null &&
    !result.pok && !result.received && !result.warnings.length;
  if (result.status !== 'accepted') return !result.pok && !result.received;
  return result.attempts > 0 && typeof result.pok === 'string' &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}-(?!ff)[a-f0-9]{2}$/i.test(result.pok) &&
    typeof result.received === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?(?:Z|[+-]\d\d:\d\d)$/.test(result.received) &&
    Number.isFinite(Date.parse(result.received)) && result.code == null;
}

// Local consistency check only. No signing material lives on the phone.
export async function checksum(details, records) {
  const bytes = new TextEncoder().encode(JSON.stringify([details, records]));
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))));
}
