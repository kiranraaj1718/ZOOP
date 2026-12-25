<script>
  import { t } from '../i18n/index.svelte.js';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import Button from './Button.svelte';
  import Field from './Field.svelte';
  import Notice from './Notice.svelte';
  import StatusBadge from './StatusBadge.svelte';

  /** The trip's attendant; before the start the office can choose another one, or none, with a reason. */
  let { trip, onchanged } = $props();
  const open = $derived(['scheduled', 'ready'].includes(trip.status) && session.can('trips.manage'));
  const attendants = createResource(api.attendants);
  let editing = $state(false);
  let form = $state({ attendantId: '', reason: '' });
  function start() {
    form = { attendantId: trip.attendant?.id ?? '', reason: '' };
    editing = true;
    attendants.reload();
  }
  const save = createAction(async () => {
    await api.setTripAttendant(trip.id, { attendantId: form.attendantId || null, reason: form.reason });
    editing = false;
    await onchanged?.();
  });
</script>

<div>
  <dt class="text-muted">{t('Attendant')}</dt>
  <dd class="font-medium">
    {#if trip.attendant}
      {trip.attendant.name}{#if trip.attendant.phone}<span class="block font-normal text-muted">{trip.attendant.phone}</span>{/if}
    {:else}
      <StatusBadge tone="warn" label={t('No attendant')} />
    {/if}
    {#if open && !editing && (session.can('drivers.read') || session.can('fleet.manage'))}
      <button type="button" class="mt-1 block text-sm font-normal text-brand-700 underline" onclick={start}>
        {t('Change for this trip')}
      </button>
    {/if}
  </dd>
  {#if editing}
    <form
      class="mt-3 space-y-3"
      onsubmit={(event) => {
        event.preventDefault();
        save.run();
      }}
    >
      <Field
        label={t('Attendant for this trip')}
        options={[
          { value: '', label: 'No attendant' },
          ...(attendants.data?.items ?? []).map((item) => ({ value: item.id, label: item.name })),
        ]}
        disabled={!attendants.data}
        bind:value={form.attendantId}
        error={save.field('attendantId')}
      />
      <Field label={t('Reason')} required maxlength="300" bind:value={form.reason} error={save.field('reason')} />
      {#if attendants.error}<Notice tone="bad">
          {t('The attendants could not be loaded: {message}', { message: attendants.error.message })}
        </Notice>{/if}
      {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
      <div class="flex gap-2">
        <Button type="submit" busy={save.busy} disabled={!attendants.data}>{t('Save')}</Button>
        <Button onclick={() => (editing = false)}>{t('Cancel')}</Button>
      </div>
    </form>
  {/if}
</div>
