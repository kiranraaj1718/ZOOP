<script>
  import { t } from '../i18n/index.svelte.js';
  import { push, replace, router } from 'svelte-spa-router';
  import { untrack } from 'svelte';
  import Button from '../components/Button.svelte';
  import NewPassword from '../components/NewPassword.svelte';
  import Notice from '../components/Notice.svelte';
  import EntryLayout from '../layouts/EntryLayout.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';

  let token = $state('');
  let password = $state('');
  let valid = $state(false);
  let done = $state(false);

  // The token is removed from the address, so it does not stay visible or in the browser history.
  $effect(() => {
    const found = new URLSearchParams(router.querystring).get('token');
    if (!found) return;
    untrack(() => (token = found));
    replace('/set-password');
  });

  const save = createAction(async () => {
    await api.setPassword({ token, password });
    done = true;
  });
</script>

<EntryLayout title={t('Choose your password')}>
  {#if done}
    <div class="space-y-5">
      <Notice tone="good">{t('Your password is set. You can now log in with your email address.')}</Notice>
      <Button kind="primary" onclick={() => push('/login')}>{t('Go to login')}</Button>
    </div>
  {:else if !token}
    <Notice tone="bad">{t('This page needs the link that your administrator gave you. Please open that link again.')}</Notice>
  {:else}
    <form
      class="space-y-4"
      onsubmit={(event) => {
        event.preventDefault();
        if (valid) save.run();
      }}
    >
      {#if save.error && !save.field('password')}<Notice tone="bad">{save.error.message}</Notice>{/if}
      <NewPassword bind:value={password} bind:valid error={save.field('password')} />
      <Button type="submit" kind="primary" busy={save.busy} disabled={!valid}>{t('Save password')}</Button>
    </form>
  {/if}
</EntryLayout>
