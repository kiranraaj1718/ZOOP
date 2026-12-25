<script>
  import { t } from '../i18n/index.svelte.js';
  import { push } from 'svelte-spa-router';
  import Message from '../components/Message.svelte';
</script>

<svelte:head><title>{t('Page not found · School Transport')}</title></svelte:head>

<Message
  title={t('Page not found')}
  text="The address may be wrong, or the page may have moved."
  action={{ label: 'Go to home', run: () => push('/') }}
/>
