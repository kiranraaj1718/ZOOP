<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import ConcernThread from '../components/ConcernThread.svelte';
  import FamilyPage from '../components/FamilyPage.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { family } from '../stores/family.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { CONCERN_CATEGORY, CONCERN_STATUS } from '../utils/concerns.js';

  /** A parent's concerns about the own children's transport, and the school office's replies. */
  const concerns = createResource(() => api.ownConcerns());
  concerns.reload();
  const options = Object.entries(CONCERN_CATEGORY).map(([value, label]) => ({ value, label }));

  let category = $state('delay');
  let subject = $state('');
  let message = $state('');
  let busy = $state(false);
  let error = $state(null);
  let sent = $state(false);
  let replies = $state({});
  const ofChild = (items) => items.filter((item) => item.studentId === family.selected);

  async function raise(event) {
    event.preventDefault();
    busy = true;
    error = null;
    sent = false;
    try {
      await api.raiseConcern(family.selected, { category, subject, message });
      subject = '';
      message = '';
      sent = true;
      await concerns.reload();
    } catch (failure) {
      error = failure.message;
    } finally {
      busy = false;
    }
  }
  async function add(item) {
    busy = true;
    error = null;
    try {
      await api.addToConcern(item.id, { message: replies[item.id] });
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
  title={t('Concerns')}
  text="Tell the school office about a problem with your child's transport. Replies appear here and in your notifications."
/>
<FamilyPage>
  <div class="space-y-6">
    <Card title={t('Raise a concern')}>
      <form class="space-y-4" onsubmit={raise}>
        <Field label={t('About')} bind:value={category} {options} />
        <Field label={t('Subject')} bind:value={subject} required minlength="3" maxlength="120" />
        <Field label={t('What happened')} bind:value={message} textarea rows="4" required minlength="3" maxlength="1000" />
        <p class="text-xs text-muted">{t('Only the school office and you see this.')}</p>
        {#if error}<Notice tone="bad">{error}</Notice>{/if}
        {#if sent}<Notice tone="good">{t('Sent to the school office.')}</Notice>{/if}
        <Button type="submit" kind="primary" {busy}>{t('Send to the office')}</Button>
      </form>
    </Card>
    <Loadable resource={concerns} rows={3}>
      {#snippet children(data)}
        {@const items = ofChild(data.items)}
        {#if items.length === 0}
          <p class="text-sm text-muted">{t('No concerns raised for this child.')}</p>
        {:else}
          <ul class="space-y-4" aria-label={t('Your concerns')}>
            {#each items as item (item.id)}
              <li>
                <Card title={item.subject}>
                  {#snippet action()}<StatusBadge
                      tone={CONCERN_STATUS[item.status].tone}
                      label={CONCERN_STATUS[item.status].label}
                    />{/snippet}
                  <p class="mb-3 text-sm text-muted">{CONCERN_CATEGORY[item.category]}</p>
                  <ConcernThread messages={item.messages} />
                  {#if item.status !== 'resolved'}
                    <div class="mt-3 space-y-2">
                      <Field label={t('Add to this concern')} bind:value={replies[item.id]} textarea rows="2" maxlength="1000" />
                      <Button disabled={(replies[item.id] ?? '').trim().length < 3} {busy} onclick={() => add(item)}>
                        {t('Add')}
                      </Button>
                    </div>
                  {/if}
                </Card>
              </li>
            {/each}
          </ul>
        {/if}
      {/snippet}
    </Loadable>
  </div>
</FamilyPage>
