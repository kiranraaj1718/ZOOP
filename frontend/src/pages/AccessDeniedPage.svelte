<script>
  import { t } from '../i18n/index.svelte.js';
  import { push } from 'svelte-spa-router';
  import Message from '../components/Message.svelte';
  import PageHeading from '../components/PageHeading.svelte';
</script>

<PageHeading title={t('No access')} />
<Message
  title={t('Your account cannot open this page')}
  text="If you need it for your work, ask your administrator."
  action={{ label: 'Go to home', run: () => push('/') }}
/>
