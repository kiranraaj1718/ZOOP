<script>
  import { push } from 'svelte-spa-router';
  import Message from '../components/Message.svelte';
</script>

<svelte:head><title>Page not found · School Transport</title></svelte:head>

<Message
  title="Page not found"
  text="The address may be wrong, or the page may have moved."
  action={{ label: 'Go to system status', run: () => push('/') }}
/>
