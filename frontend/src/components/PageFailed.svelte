<script>
  import { t } from '../i18n/index.svelte.js';
  import { router } from 'svelte-spa-router';
  import Message from './Message.svelte';

  /** Shown instead of a broken page. Opening another page clears it, so one fault cannot block the rest. */
  let { reset } = $props();
  const brokenAt = router.location;
  $effect(() => {
    if (router.location !== brokenAt) reset();
  });
</script>

<Message
  tone="bad"
  title={t('This page stopped working')}
  text="Try again. If it keeps happening, reload the browser."
  action={{ label: 'Try again', run: reset }}
/>
