<script>
  import { t } from '../i18n/index.svelte.js';
  import Field from './Field.svelte';

  /** New password with repetition. "valid" tells the form whether both entries match. */
  let { value = $bindable(''), valid = $bindable(false), error } = $props();
  let repeated = $state('');
  let checked = $state(false);
  $effect(() => {
    valid = value.length > 0 && value === repeated;
  });
</script>

<Field
  label={t('New password')}
  type="password"
  autocomplete="new-password"
  required
  minlength="12"
  hint={t('At least 12 characters. A few unrelated words are easy to remember and hard to guess.')}
  bind:value
  {error}
/>
<Field
  label={t('Repeat new password')}
  type="password"
  autocomplete="new-password"
  required
  bind:value={repeated}
  onblur={() => (checked = true)}
  error={checked && repeated && repeated !== value ? 'does not match the new password' : undefined}
/>
