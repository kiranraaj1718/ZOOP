<script>
  import { t } from '../i18n/index.svelte.js';
  import { family } from '../stores/family.svelte.js';
  import OfflineAsOf from './OfflineAsOf.svelte';
  import ChildPicker from './ChildPicker.svelte';
  import Message from './Message.svelte';
  import Notice from './Notice.svelte';
  import Skeleton from './Skeleton.svelte';

  /** Everything the pages of a parent have in common: loading, errors, no children, and the choice of a child. */
  let { children, picker = true } = $props();
  $effect(() => family.use());
</script>

<OfflineAsOf at={family.asOf} />
{#if family.error && !family.items}
  <Message
    tone="bad"
    title={t('Your children cannot be shown')}
    text={family.error.message}
    action={{ label: 'Try again', run: family.reload }}
  />
{:else if !family.items}
  <div class="space-y-4" role="status">
    <span class="sr-only">{t('Loading')}</span>
    <Skeleton class="h-14 w-full" /><Skeleton class="h-48 w-full" />
  </div>
{:else if family.items.length === 0}
  <Message
    title={t('No children linked yet')}
    text="Please ask the school's transport office to link your children to this account."
  />
{:else}
  {#if family.offline}
    <div class="mb-4">
      <Notice tone="bad">{t('No live connection. What you see may be old. It is tried again by itself.')}</Notice>
    </div>
  {/if}
  {#if picker}<ChildPicker />{/if}
  {#if family.child}{@render children(family.child)}{/if}
{/if}
