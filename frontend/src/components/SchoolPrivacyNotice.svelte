<script>
  import { t } from '../i18n/index.svelte.js';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { formatDateTime } from '../utils/format.js';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import Field from './Field.svelte';
  import Loadable from './Loadable.svelte';
  import Notice from './Notice.svelte';

  /**
   * The school's privacy notice for parents (harden-security-and-recovery 6.1). Publishing makes a new version; every
   * parent of a child at the school then reads and accepts it once, at the next visit. Earlier versions stay listed.
   */
  let { schoolId } = $props();
  const versions = createResource(() => api.privacyNotices(schoolId));
  $effect(() => {
    void schoolId;
    versions.reload();
  });
  let writing = $state(false);
  let title = $state('');
  let text = $state('');
  let done = $state(null);
  const publish = createAction(async () => {
    const answer = await api.publishPrivacyNotice(schoolId, { title, text });
    done = answer.version;
    writing = false;
    await versions.reload();
  });
  function start() {
    const current = versions.data?.items[0];
    title = current?.title ?? 'How we use transport data';
    text = current?.text ?? '';
    done = null;
    writing = true;
  }
</script>

<Card title={t('Privacy notice for parents')}>
  <Loadable resource={versions}>
    {#snippet children({ items })}
      {#if done}<Notice tone="good">
          {t('Version {done} published. Parents will be asked to read it at their next visit.', { done })}
        </Notice>{/if}
      {#if !items.length}
        <p class="text-sm text-muted">{t('No notice published yet. Parents are not asked to read one.')}</p>
      {:else}
        <ul class="divide-y divide-line text-sm" aria-label={t('Privacy notice versions')}>
          {#each items as item (item.version)}
            <li class="py-2">
              <span class="font-medium">{t('Version {version}: {title}', { version: item.version, title: item.title })}</span>
              <span class="text-muted">
                · {item.publishedBy
                  ? t('published {at} by {by}', { at: formatDateTime(item.publishedAt), by: item.publishedBy })
                  : t('published {at}', { at: formatDateTime(item.publishedAt) })} · {item.acknowledgements === 1
                  ? t('accepted by 1 parent')
                  : t('accepted by {count} parents', { count: item.acknowledgements })}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
      {#if writing}
        <form
          class="mt-4 space-y-3"
          onsubmit={(event) => {
            event.preventDefault();
            publish.run();
          }}
        >
          <Field label={t('Title')} bind:value={title} required minlength="3" maxlength="120" />
          <Field
            label={t('Notice text')}
            textarea
            rows={10}
            bind:value={text}
            required
            minlength="20"
            maxlength="20000"
            hint="Have it checked by the school's legal adviser before publishing."
          />
          {#if publish.error}<Notice tone="bad">{publish.error.message}</Notice>{/if}
          <div class="flex flex-wrap gap-3">
            <Button type="submit" kind="primary" busy={publish.busy}>
              {t('Publish version {version}', { version: (items[0]?.version ?? 0) + 1 })}
            </Button>
            <Button onclick={() => (writing = false)}>{t('Cancel')}</Button>
          </div>
        </form>
      {:else}
        <div class="mt-4"><Button onclick={start}>{items.length ? 'Publish a new version' : 'Publish a notice'}</Button></div>
      {/if}
    {/snippet}
  </Loadable>
</Card>
