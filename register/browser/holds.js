// A catalogue write or a delayed open must never release a stop, even
// if another window has not processed its storage events yet. A full
// online opening may release only the exact stop seen before its request.
export const restricted = condition => condition !== 'ready' && condition !== 'connection';

export function phoneHolds(storage, prefix) {
  const key = prefix + 'stop';
  const released = prefix + 'cleared';
  function read(profile) {
    if (!profile) return;
    const value = JSON.parse(storage.getItem(key));
    if (!value || value.register !== profile.register || value.generation !== profile.generation) return;
    if (!value.id || !['closed', 'period', 'certificate', 'review'].includes(value.condition) ||
        !Number.isSafeInteger(value.expires)) throw new Error('Invalid stop');
    return value;
  }

  function restore(profile) {
    const stop = read(profile);
    if (!stop || storage.getItem(released) === stop.id) return false;
    Object.assign(profile, { condition: stop.condition, expires: stop.expires });
    return true;
  }

  function record(profile, condition, expires) {
    // An expired certificate still allows backing up previous sales.
    // Keep an active stronger stop, with a new ID so an earlier opening
    // cannot clear either restriction.
    if (condition === 'certificate' && restore(profile) && profile.condition !== 'certificate') {
      condition = profile.condition;
      expires = profile.expires;
    }
    Object.assign(profile, { condition, expires });
    const { register, generation } = profile;
    storage.setItem(key, JSON.stringify({ register, generation, condition, expires, id: crypto.randomUUID() }));
  }

  function apply(profile, observed) {
    if (restricted(profile.condition)) {
      record(profile, profile.condition, profile.expires);
      return;
    }
    if (profile.condition === 'ready' && observed && read(profile)?.id === observed) {
      storage.setItem(released, observed);
    }
    restore(profile);
  }

  return { key, record, restore, apply, observe: profile => read(profile)?.id };
}
