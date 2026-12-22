// One operator and optionally one helper. Keep real addresses in
// Cloudflare Access and encrypted bindings only. Never canonicalise aliases.
export function accounts(value, support = '') {
  if (typeof value !== 'string' || typeof support !== 'string') return null;
  const users = value.split(',').map(mail => mail.trim().toLowerCase());
  const helper = support.trim().toLowerCase();
  if (users.length !== (helper ? 2 : 1) || new Set(users).size !== users.length ||
      (helper && !users.includes(helper))) return null;
  for (const mail of users) {
    if (mail.length > 254 || !/^[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(mail)) return null;
  }
  return { operator: users.find(user => user !== helper), helper };
}
