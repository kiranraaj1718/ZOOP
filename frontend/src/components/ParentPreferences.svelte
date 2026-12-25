<script>
  import { t } from '../i18n/index.svelte.js';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import CheckboxField from './CheckboxField.svelte';
  import Field from './Field.svelte';
  import Notice from './Notice.svelte';

  const CHANNELS = {
    app: { label: 'In this application', disabled: true, checked: true },
    email: { label: 'By email (coming soon)', disabled: true },
    push: { label: 'On my phone (coming soon)', disabled: true },
  };
  const { profile } = session.user;
  let contact = $state({ ...profile.secondaryContact });
  let chosen = $state({
    app: true,
    email: profile.notifyBy.includes('email'),
    push: profile.notifyBy.includes('push'),
  });
  // Phone messages a parent may turn off (add-notification-channels). Safety messages, cancellations and absences
  // always go and are not listed.
  const KINDS = {
    approaching: 'The bus is close',
    arrived: 'The bus has arrived',
    delayed: 'The bus is late',
    delay_recovered: 'The bus is back on time',
    early_arrival: 'The bus is early',
    trip_started: 'The trip has started',
    trip_completed: 'The trip has ended',
    boarded: 'My child got on',
    dropped_off: 'My child got off',
    deletion_decided: 'Answers to data deletion requests',
    concern_answered: 'Answers to my concerns',
  };
  let wanted = $state(Object.fromEntries(Object.keys(KINDS).map((kind) => [kind, !profile.mutedKinds?.includes(kind)])));
  let quiet = $state(Boolean(profile.quietHours));
  let quietFrom = $state(profile.quietHours?.from ?? '21:00');
  let quietTo = $state(profile.quietHours?.to ?? '06:30');
  let saved = $state(false);
  const save = createAction(async () => {
    saved = false;
    // In-app delivery stays on so important bus alerts are never silently dropped.
    const notifyBy = ['app', ...['email', 'push'].filter((key) => chosen[key])];
    const mutedKinds = Object.keys(KINDS).filter((kind) => !wanted[kind]);
    const quietHours = quiet ? { from: quietFrom, to: quietTo } : null;
    session.update(await api.updateParent({ secondaryContact: contact, notifyBy, mutedKinds, quietHours }));
    saved = true;
  });
</script>

<Card title={t('Contact and messages')}>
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
    <fieldset>
      <legend class="mb-2 text-sm font-medium">{t('How do you want to be told about the bus?')}</legend>
      <div class="grid gap-2 sm:grid-cols-3">
        {#each Object.entries(CHANNELS) as [key, channel] (key)}
          <CheckboxField label={channel.label} disabled={channel.disabled} bind:checked={chosen[key]} />
        {/each}
      </div>
      <p class="mt-2 text-sm text-muted">
        {t(
          'In-app notifications are always active so trip and safety alerts are not missed. Email and phone push notifications are not available yet.',
        )}
      </p>
    </fieldset>
    <fieldset>
      <legend class="mb-2 text-sm font-medium">{t('Phone messages')}</legend>
      <p class="mb-2 text-sm text-muted">
        {t(
          "Choose what may reach your phone once phone messages are turned on. Everything stays in the app's list. Safety alerts, cancelled trips and absences always reach you, also at night.",
        )}
      </p>
      <div class="grid gap-2 sm:grid-cols-2">
        {#each Object.entries(KINDS) as [kind, label] (kind)}
          <CheckboxField {label} bind:checked={wanted[kind]} />
        {/each}
      </div>
      <div class="mt-3">
        <CheckboxField label={t('Quiet hours: no phone messages for these at night')} bind:checked={quiet} />
      </div>
      {#if quiet}
        <div class="mt-2 grid max-w-sm grid-cols-2 gap-4">
          <Field label={t('From')} type="time" required bind:value={quietFrom} error={save.field('quietHours')} />
          <Field label={t('Until')} type="time" required bind:value={quietTo} />
        </div>
      {/if}
    </fieldset>
    {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
    {#if saved}<Notice tone="good">{t('Your choices are saved.')}</Notice>{/if}
    <Button type="submit" busy={save.busy}>{t('Save choices')}</Button>
  </form>
</Card>
