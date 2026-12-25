/**
 * One periodic job that never runs twice at once. The timer skips a tick while a round is running; a direct call
 * (`now()`) waits for a running round and then runs its own, so whatever was stored before the call is handled when
 * it resolves (F-43, 25 Dec 2026: a direct call used to return at once while the timer's round was still busy).
 */
export function serialRounds(work) {
  let current = null;
  const tick = () => {
    current ??= Promise.resolve()
      .then(work)
      .finally(() => {
        current = null;
      });
    return current;
  };
  const now = async () => {
    if (current) await current;
    return tick();
  };
  return { tick, now };
}
