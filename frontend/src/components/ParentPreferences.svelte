<script>
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import CheckboxField from './CheckboxField.svelte';
  import Field from './Field.svelte';
  import Notice from './Notice.svelte';

  const CHANNELS = { app: 'In this application', email: 'By email', push: 'On my phone' };
  const { profile } = session.user;
  let contact = $state({ ...profile.secondaryContact });
  let chosen = $state(Object.fromEntries(Object.keys(CHANNELS).map((key) => [key, profile.notifyBy.includes(key)])));
  let saved = $state(false);
  const save = createAction(async () => {
    saved = false;
    const notifyBy = Object.keys(CHANNELS).filter((key) => chosen[key]);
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
        {#each Object.entries(CHANNELS) as [key, label] (key)}<CheckboxField {label} bind:checked={chosen[key]} />{/each}
      </div>
      <p class="mt-2 text-sm text-muted">
        Messages in this application are sent now. Email and phone messages are not sent yet; your choice is kept for when they
        are.
      </p>
    </fieldset>
    {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
    {#if saved}<Notice tone="good">Your choices are saved.</Notice>{/if}
    <Button type="submit" busy={save.busy}>Save choices</Button>
  </form>
</Card>
