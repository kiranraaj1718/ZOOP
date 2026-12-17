<script>
  import { push } from 'svelte-spa-router';
  import Message from '../components/Message.svelte';
  import PageHeading from '../components/PageHeading.svelte';
</script>

<PageHeading title="No access" />
<Message
  title="Your account cannot open this page"
  text="If you need it for your work, ask your administrator."
  action={{ label: 'Go to home', run: () => push('/') }}
/>
