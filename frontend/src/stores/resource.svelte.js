/**
 * Loads data and tracks its state: loading, data, error. Old data stays visible while new data
 * loads or if a reload fails, so the screen does not flicker or go blank.
 */
export function createResource(load) {
  let data = $state.raw(null);
  let error = $state.raw(null);
  let loading = $state(false);
  let latest = 0;

  return {
    get data() {
      return data;
    },
    get error() {
      return error;
    },
    get loading() {
      return loading;
    },
    async reload() {
      const current = ++latest;
      loading = true;
      try {
        const result = await load();
        // An older request that finishes late must not replace a newer answer.
        if (current !== latest) return;
        data = result;
        error = null;
      } catch (reason) {
        if (current === latest) error = reason;
      } finally {
        if (current === latest) loading = false;
      }
    },
  };
}
