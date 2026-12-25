<script>
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import Field from './Field.svelte';
  import Notice from './Notice.svelte';

  /** The attendant who goes with the bus unless the office chooses another one for a trip. */
  let { bus, onsaved } = $props();
  const attendants = createResource(api.attendants);
  // Follows the saved attendant and can be changed in the form.
  let choice = $derived(bus.attendantId ?? '');
  let saved = $state(false);
  $effect(() => {
    attendants.reload();
  });
  const current = $derived((attendants.data?.items ?? []).find((item) => item.id === bus.attendantId));
  const save = createAction(async () => {
    saved = false;
    await api.setBusAttendant(bus.id, { version: bus.version, attendantId: choice || null });
    saved = true;
    await Promise.all([attendants.reload(), onsaved?.()]);
  });
</script>

<Card title="Attendant">
  {#if session.can('fleet.manage')}
    <form
      class="space-y-4"
      onsubmit={(event) => {
        event.preventDefault();
        save.run();
      }}
    >
      <Field
        label="Attendant"
        options={[
          { value: '', label: 'No attendant' },
          ...(attendants.data?.items ?? []).map((item) => ({
            value: item.id,
            label: item.bus && item.id !== bus.attendantId ? `${item.name} (with ${item.bus})` : item.name,
          })),
        ]}
        disabled={!attendants.data}
        hint="The attendant marks attendance and hands children over. The office can choose another one for a single trip."
        bind:value={choice}
        error={save.field('attendantId')}
      />
      {#if attendants.error}<Notice tone="bad">The attendants could not be loaded: {attendants.error.message}</Notice>{/if}
      {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
      {#if saved}<Notice tone="good">The attendant is saved.</Notice>{/if}
      <Button type="submit" busy={save.busy} disabled={!attendants.data}>Save attendant</Button>
    </form>
  {:else}
    <p class={current ? 'font-medium' : 'text-muted'}>{current?.name ?? 'No attendant is assigned.'}</p>
  {/if}
</Card>
