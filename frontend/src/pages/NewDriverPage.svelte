<script>
  import { t } from '../i18n/index.svelte.js';
  import DriverFields from '../components/DriverFields.svelte';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import OneTimeLink from '../components/OneTimeLink.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { numberOrNull } from '../utils/options.js';

  const empty = () => ({
    licenceNumber: '',
    licenceExpiry: '',
    licenceCategory: '',
    experienceYears: '',
    employment: 'permanent',
    availability: 'available',
    emergencyContact: { name: '', phone: '' },
    notes: '',
  });

  const accounts = createResource(async () => (await api.driverAccounts()).items);
  $effect(() => {
    if (session.can('fleet.manage')) accounts.reload();
  });

  let mode = $state('existing');
  let accountId = $state('');
  let account = $state({ name: '', email: '', phone: '' });
  let form = $state(empty());
  let created = $state.raw(null);
  let existingAccounts = $derived(accounts.data ?? []);

  $effect(() => {
    if (existingAccounts.length === 0 && session.can('users.manage')) mode = 'new';
  });

  const save = createAction(async () => {
    const details = {
      ...form,
      experienceYears: numberOrNull(form.experienceYears),
    };
    const body =
      mode === 'existing'
        ? { userId: accountId, ...details }
        : {
            ...details,
            account: {
              email: account.email,
              name: account.name,
              phone: account.phone.trim() || null,
            },
          };
    created = await api.createDriver(body);
  });
</script>

<PageHeading title={t('Add driver')} text="Link an existing driver account or create a login for a new driver." />

{#if created}
  <div class="space-y-5">
    {#if created.link}<OneTimeLink link={created.link} name={created.driver.name} />{/if}
    <div class="flex flex-wrap gap-3">
      <Button href="#/drivers/{created.driver.id}">{t('Open driver')}</Button>
      <Button
        onclick={() => {
          created = null;
          form = empty();
          account = { name: '', email: '', phone: '' };
          accountId = '';
          save.clear();
        }}
      >
        {t('Add another driver')}
      </Button>
    </div>
  </div>
{:else}
  <Loadable resource={accounts} rows={2}>
    <form
      class="space-y-5"
      onsubmit={(event) => {
        event.preventDefault();
        save.run();
      }}
    >
      <Card title={t('Account')}>
        <div class="space-y-4">
          <fieldset>
            <legend class="mb-2 text-sm font-medium">{t('Which account does this driver use?')}</legend>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="flex items-start gap-3 rounded-lg border border-line p-3">
                <input
                  type="radio"
                  name="mode"
                  value="existing"
                  class="mt-0.5 size-4"
                  bind:group={mode}
                  disabled={existingAccounts.length === 0}
                />
                <span>
                  <span class="block text-sm font-medium">{t('Existing driver account')}</span>
                  <span class="block text-sm text-muted">
                    {existingAccounts.length === 0
                      ? 'No driver account is waiting for a record.'
                      : `${existingAccounts.length} available`}
                  </span>
                </span>
              </label>
              <label class="flex items-start gap-3 rounded-lg border border-line p-3">
                <input
                  type="radio"
                  name="mode"
                  value="new"
                  class="mt-0.5 size-4"
                  bind:group={mode}
                  disabled={!session.can('users.manage')}
                />
                <span>
                  <span class="block text-sm font-medium">{t('Create a new account')}</span>
                  <span class="block text-sm text-muted">
                    {session.can('users.manage')
                      ? 'The driver receives an activation link.'
                      : 'You need permission to manage users.'}
                  </span>
                </span>
              </label>
            </div>
          </fieldset>

          {#if mode === 'existing'}
            <Field
              label={t('Driver account')}
              required
              options={[
                { value: '', label: 'Choose an account' },
                ...existingAccounts.map((item) => ({ value: item.id, label: `${item.name} (${item.email})` })),
              ]}
              bind:value={accountId}
              error={save.field('userId')}
            />
          {:else}
            <div class="grid gap-4 sm:grid-cols-2">
              <Field label={t('Name')} required maxlength="100" bind:value={account.name} error={save.field('account.name')} />
              <Field label={t('Email')} type="email" required bind:value={account.email} error={save.field('account.email')} />
              <Field label={t('Phone (optional)')} type="tel" bind:value={account.phone} error={save.field('account.phone')} />
            </div>
          {/if}
        </div>
      </Card>

      <Card title={t('Driver details')}>
        <DriverFields bind:form action={save} />
      </Card>

      {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
      <div class="flex flex-wrap gap-3">
        <Button type="submit" kind="primary" busy={save.busy}>{t('Add driver')}</Button>
        <Button href="#/drivers">{t('Cancel')}</Button>
      </div>
    </form>
  </Loadable>
{/if}
