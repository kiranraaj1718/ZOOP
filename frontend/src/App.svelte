<script>
  import Router from 'svelte-spa-router';
  import Message from './components/Message.svelte';
  import AppLayout from './layouts/AppLayout.svelte';
  import { routes } from './routes.js';
</script>

<AppLayout>
  <!-- One broken page shows a message here and leaves the menu working. -->
  <svelte:boundary onerror={(error) => console.error(error)}>
    <Router {routes} />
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
