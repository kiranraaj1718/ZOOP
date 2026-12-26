import { serverText } from '../i18n/serverMessages.js';

/** Runs something the user asked for, such as saving a form, and tracks its state. */
export function createAction(work) {
  let busy = $state(false);
  let error = $state.raw(null);

  return {
    get busy() {
      return busy;
    },
    get error() {
      return error;
    },
    /** The message for one field of a form, for example "profile.licenceNumber". */
    field: (name) => {
      const message = error?.details?.find((detail) => detail.field === name || detail.field.endsWith(`.${name}`))?.message;
      return message && serverText(message);
    },
    clear: () => (error = null),
    /** Returns true when it worked. A second click while busy does nothing. */
    async run(...values) {
      if (busy) return false;
      busy = true;
      error = null;
      try {
        await work(...values);
        return true;
      } catch (reason) {
        error = reason;
        return false;
      } finally {
        busy = false;
      }
    },
  };
}
