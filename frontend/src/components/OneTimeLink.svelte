<script>
  import { t } from '../i18n/index.svelte.js';
  import Copy from '@lucide/svelte/icons/copy';
  import { formatDateTime } from '../utils/format.js';
  import Button from './Button.svelte';
  import Notice from './Notice.svelte';

  /** A link for choosing a password. It is shown once, because the server keeps only a fingerprint of it. */
  let { link, name } = $props();
  let copied = $state(false);
  let field = $state();
  // The part after # is never sent to a server, so the link does not end up in server logs.
  const address = $derived(`${location.origin}${location.pathname}#/set-password?token=${link.token}`);

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
    } catch {
      field.select();
      return;
    }
    copied = true;
  }
</script>

<Notice tone="good">
  <p class="font-semibold">
    {link.purpose === 'activate' ? t('Activation link for {name}', { name }) : t('Password reset link for {name}', { name })}
  </p>
  <p class="mt-1 text-ink">
    {t(
      'Give this link to {name} in person or by a private message. It works once, until {expiresAt}, and is not shown again. Anyone who has it can choose the password.',
      { name, expiresAt: formatDateTime(link.expiresAt) },
    )}
  </p>
  <div class="mt-3 flex flex-wrap gap-2">
    <input
      bind:this={field}
      class="min-h-11 min-w-0 flex-1 rounded-lg border border-[#7b8c99] bg-white px-3 text-ink"
      readonly
      value={address}
      aria-label={t('One-time link')}
      onfocus={(event) => event.target.select()}
    />
    <Button icon={Copy} onclick={copy}>{copied ? 'Copied' : 'Copy link'}</Button>
  </div>
</Notice>
