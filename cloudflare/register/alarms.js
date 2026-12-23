// A Durable Object has one alarm. Only serialise its short storage
// operations. Never keep this queue waiting on a network call.
export function alarmScheduler(storage) {
  let pending = Promise.resolve();
  return function schedule(deadline, watchdog) {
    const update = pending.then(async () => {
      const before = await storage.getAlarm();
      // Re-read the journal after the await. A new receipt or an alert
      // may have arrived while the alarm was processing other work.
      const when = typeof deadline === 'function' ? deadline() : deadline;
      if (!Number.isSafeInteger(when)) throw new Error('Invalid alarm time');
      // A completion can move its own crash watchdog later. It cannot
      // postpone a different wakeup set during the operation.
      if (before === null || before > when || before === watchdog) await storage.setAlarm(when);
    });
    pending = update.catch(() => {}); // The caller observes its own failure.
    return update;
  };
}
