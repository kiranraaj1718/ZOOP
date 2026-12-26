<script>
  import { t } from '../i18n/index.svelte.js';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import Field from './Field.svelte';
  import Notice from './Notice.svelte';

  const { profile } = session.user;
  let contact = $state({ ...profile.secondaryContact });
  let saved = $state(false);
  const save = createAction(async () => {
    saved = false;
    session.update(await api.updateParent({ secondaryContact: contact }));
    saved = true;
  });
</script>

<Card title={t('Second contact')}>
  <form
    class="space-y-4"
    onsubmit={(event) => {
      event.preventDefault();
      save.run();
    }}
  >
    <div class="grid gap-4 sm:grid-cols-2">
      <Field label={t('Second contact (optional)')} maxlength="100" bind:value={contact.name} error={save.field('name')} />
      <Field label={t('Phone of second contact (optional)')} type="tel" bind:value={contact.phone} error={save.field('phone')} />
    </div>
    {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
    {#if saved}<Notice tone="good">{t('Your second contact is saved.')}</Notice>{/if}
    <Button type="submit" busy={save.busy}>{t('Save')}</Button>
  </form>
</Card>
