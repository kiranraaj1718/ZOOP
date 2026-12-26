<script>
  import { api } from '../services/api.js';
  import { language, languageChoice, LANGUAGES, setLanguage, t } from '../i18n/index.svelte.js';
  import { session } from '../stores/session.svelte.js';

  /**
   * English or Tamil (add-tamil-and-driver-mode). Logged in, the choice is also saved to the account, so the person's
   * notifications follow it. While Tamil is chosen, a line says that the Tamil text is still a draft.
   */
  let { compact = false } = $props();

  async function choose(code) {
    setLanguage(code);
    if (session.user) {
      try {
        session.update(await api.updateMe({ language: code }));
      } catch {
        // Kept on this device; the account is updated with the next change.
      }
    } else languageChoice.beforeLogin = true;
  }
</script>

<div class={['text-sm', !compact && 'space-y-1']}>
  <div role="group" aria-label={t('Language / மொழி')} class="inline-flex overflow-hidden rounded-lg border border-line">
    {#each Object.entries(LANGUAGES) as [code, name] (code)}
      <button
        type="button"
        lang={code}
        class={['min-h-11 px-3', language.current === code ? 'bg-brand-700 font-semibold text-white' : 'bg-white']}
        aria-pressed={language.current === code}
        onclick={() => choose(code)}
      >
        {name}
      </button>
    {/each}
  </div>
  {#if language.current === 'ta' && !compact}
    <p class="text-muted">{t('Tamil texts are a draft and are being checked.')}</p>
  {/if}
</div>
