<script>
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
  let saved = $state(false);
  const save = createAction(async () => {
    saved = false;
    // In-app delivery stays on so important bus alerts are never silently dropped.
    const notifyBy = ['app', ...['email', 'push'].filter((key) => chosen[key])];
    session.update(await api.updateParent({ secondaryContact: contact, notifyBy }));
    saved = true;
  });
</script>

<Card title="Contact and messages">
  <form
    class="space-y-4"
    onsubmit={(event) => {
      event.preventDefault();
      save.run();
    }}
  >
    <div class="grid gap-4 sm:grid-cols-2">
      <Field label="Second contact (optional)" maxlength="100" bind:value={contact.name} error={save.field('name')} />
      <Field label="Phone of second contact (optional)" type="tel" bind:value={contact.phone} error={save.field('phone')} />
    </div>
    <fieldset>
      <legend class="mb-2 text-sm font-medium">How do you want to be told about the bus?</legend>
      <div class="grid gap-2 sm:grid-cols-3">
        {#each Object.entries(CHANNELS) as [key, channel] (key)}
          <CheckboxField label={channel.label} disabled={channel.disabled} bind:checked={chosen[key]} />
        {/each}
      </div>
      <p class="mt-2 text-sm text-muted">
        In-app notifications are always active so trip and safety alerts are not missed. Email and phone push notifications are
        not available yet.
      </p>
    </fieldset>
    {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
    {#if saved}<Notice tone="good">Your choices are saved.</Notice>{/if}
    <Button type="submit" busy={save.busy}>Save choices</Button>
  </form>
</Card>
