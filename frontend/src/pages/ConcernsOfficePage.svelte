<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import ConcernThread from '../components/ConcernThread.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Message from '../components/Message.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { session } from '../stores/session.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { CONCERN_CATEGORY, CONCERN_STATUS } from '../utils/concerns.js';
  import { formatDateTime } from '../utils/format.js';

  /** Parents' concerns for the school office. A reply is told to the parent who raised the concern. */
  let status = $state('');
  const concerns = createResource(() => api.concerns({ status: status || undefined }));
  $effect(() => {
    void status;
    concerns.reload();
  });
  const filters = [
    { value: '', label: 'All' },
    ...Object.entries(CONCERN_STATUS).map(([value, { label }]) => ({ value, label })),
  ];
  const mayAnswer = session.can('students.manage');
  let replies = $state({});
  let busy = $state(false);
  let error = $state(null);

  async function reply(item, resolve) {
    busy = true;
    error = null;
    try {
      await api.replyToConcern(item.id, { message: replies[item.id], resolve });
      replies[item.id] = '';
      await concerns.reload();
    } catch (failure) {
      error = failure.message;
    } finally {
      busy = false;
    }
  }
</script>

<PageHeading
  title={t('Parent concerns')}
  text="Problems parents raised about their children's transport. Replies go to the parent who raised them."
/>
<div class="mb-4 max-w-xs"><Field label={t('Show')} bind:value={status} options={filters} /></div>
{#if error}<div class="mb-4"><Notice tone="bad">{error}</Notice></div>{/if}
<Loadable resource={concerns} rows={4}>
  {#snippet children(data)}
    {#if data.items.length === 0}
      <Message title={t('No concerns')} text="Parents raise concerns from Concerns in their portal." />
    {:else}
      <ul class="space-y-4" aria-label={t('Parent concerns')}>
        {#each data.items as item (item.id)}
          <li>
            <Card title={item.subject}>
              {#snippet action()}<StatusBadge
                  tone={CONCERN_STATUS[item.status].tone}
                  label={CONCERN_STATUS[item.status].label}
                />{/snippet}
              <p class="mb-3 text-sm text-muted">
                {t(CONCERN_CATEGORY[item.category])} · {item.student ?? t('Removed student')} · {t('raised by {parent}, {at}', {
                  parent: item.parent,
                  at: formatDateTime(item.raisedAt),
                })}
              </p>
              <ConcernThread messages={item.messages} />
              {#if item.status === 'resolved'}
                <p class="mt-3 text-sm text-muted">
                  {t('Resolved by {resolvedBy}, {resolvedAt}.', {
                    resolvedBy: item.resolvedBy,
                    resolvedAt: formatDateTime(item.resolvedAt),
                  })}
                </p>
              {:else if mayAnswer}
                <div class="mt-3 space-y-2">
                  <Field label={t('Reply to the parent')} bind:value={replies[item.id]} textarea rows="2" maxlength="1000" />
                  <div class="flex flex-wrap gap-3">
                    <Button disabled={(replies[item.id] ?? '').trim().length < 3} {busy} onclick={() => reply(item, false)}>
                      {t('Reply')}
                    </Button>
                    <Button
                      kind="primary"
                      disabled={(replies[item.id] ?? '').trim().length < 3}
                      {busy}
                      onclick={() => reply(item, true)}
                    >
                      {t('Reply and resolve')}
                    </Button>
                  </div>
                </div>
              {/if}
            </Card>
          </li>
        {/each}
      </ul>
    {/if}
  {/snippet}
</Loadable>
