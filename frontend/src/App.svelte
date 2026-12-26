<script>
  import { t } from './i18n/index.svelte.js';
  import Router, { push, router } from 'svelte-spa-router';
  import Message from './components/Message.svelte';
  import OfflineNotice from './components/OfflineNotice.svelte';
  import PageFailed from './components/PageFailed.svelte';
  import LoginPage from './pages/LoginPage.svelte';
  import { quickFor, routesFor } from './routes.js';
  import { session } from './stores/session.svelte.js';

  session.start();

  const { user, status } = $derived(session);
  // A different user or different permissions need a fresh set of pages.
  const userKey = $derived(
    user &&
      `${user.environment}.${user.id}.${user.schoolIds}.${user.permissions}.${user.mfa?.setupOnly}.${user.privacyNoticeDue}`,
  );

  $effect(() => {
    if (status === 'user' && router.location === '/login') push('/');
  });
</script>

{#if router.location === '/set-password'}
  {#await import('./pages/SetPasswordPage.svelte') then { default: SetPasswordPage }}
    <SetPasswordPage />
  {/await}
{:else if status === 'loading'}
  <p class="grid min-h-screen place-items-center text-muted" role="status">{t('Loading')}</p>
{:else if status === 'unreachable'}
  <main class="mx-auto max-w-xl px-4 py-24">
    <h1 class="sr-only">ZOOP</h1>
    <Message
      tone="bad"
      title={globalThis.navigator?.onLine === false ? 'You are offline' : 'The server cannot be reached'}
      text="You are still logged in. Try again when the connection is back."
      action={{ label: 'Try again', run: session.start }}
    />
  </main>
{:else if status === 'guest'}
  <!-- The address stays as it is, so the user continues on the same page after logging in. -->
  <LoginPage />
{:else if user?.mfa?.setupOnly}
  {#await import('./pages/MfaSetupPage.svelte') then { default: MfaSetupPage }}
    <MfaSetupPage />
  {/await}
{:else if user?.privacyNoticeDue}
  {#await import('./pages/PrivacyNoticePage.svelte') then { default: PrivacyNoticePage }}
    <PrivacyNoticePage />
  {/await}
{:else}
  {#key userKey}
    {#await import('./layouts/AppLayout.svelte') then { default: AppLayout }}
      <AppLayout>
        <!-- One broken page shows a message here and leaves the menu working. -->
        <svelte:boundary onerror={(error) => console.error(error)}>
          <Router routes={routesFor(user)} />
          {#snippet failed(_error, reset)}
            <PageFailed {reset} />
          {/snippet}
        </svelte:boundary>
      </AppLayout>
    {/await}
  {/key}
{/if}
<OfflineNotice offsetBottom={status === 'user' && quickFor(user).length > 0} />
