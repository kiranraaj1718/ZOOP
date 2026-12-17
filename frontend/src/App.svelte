<script>
  import Router, { push, router } from 'svelte-spa-router';
  import Message from './components/Message.svelte';
  import AppLayout from './layouts/AppLayout.svelte';
  import LoginPage from './pages/LoginPage.svelte';
  import SetPasswordPage from './pages/SetPasswordPage.svelte';
  import { routesFor } from './routes.js';
  import { session } from './stores/session.svelte.js';

  session.start();

  const { user, status } = $derived(session);
  // A different user or different permissions need a fresh set of pages.
  const userKey = $derived(user && `${user.environment}.${user.id}.${user.permissions}`);

  $effect(() => {
    if (status === 'user' && router.location === '/login') push('/');
  });
</script>

{#if router.location === '/set-password'}
  <SetPasswordPage />
{:else if status === 'loading'}
  <p class="grid min-h-screen place-items-center text-muted" role="status">Loading</p>
{:else if status === 'unreachable'}
  <main class="mx-auto max-w-xl px-4 py-24">
    <h1 class="sr-only">School Transport</h1>
    <Message
      tone="bad"
      title="The server cannot be reached"
      text="You are still logged in. Try again in a moment."
      action={{ label: 'Try again', run: session.start }}
    />
  </main>
{:else if status === 'guest'}
  <!-- The address stays as it is, so the user continues on the same page after logging in. -->
  <LoginPage />
{:else}
  {#key userKey}
    <AppLayout>
      <!-- One broken page shows a message here and leaves the menu working. -->
      <svelte:boundary onerror={(error) => console.error(error)}>
        <Router routes={routesFor(user)} />
        {#snippet failed(_error, reset)}
          <Message
            tone="bad"
            title="This page stopped working"
            text="Try again. If it keeps happening, reload the browser."
            action={{ label: 'Try again', run: reset }}
          />
        {/snippet}
      </svelte:boundary>
    </AppLayout>
  {/key}
{/if}
