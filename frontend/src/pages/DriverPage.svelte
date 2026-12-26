<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import DriverFields from '../components/DriverFields.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDate } from '../utils/format.js';
  import { AVAILABILITY, EMPLOYMENT_TYPES, EXPIRY_STATUS, labelIn, USER_STATUS } from '../utils/labels.js';
  import { numberOrNull, textOrNull } from '../utils/options.js';

  let { params } = $props();
  const id = $derived(params.id);
  const driver = createResource(() => api.driver(id));
  let edit = $state(false);
  let form = $state({});
  let message = $state(null);

  $effect(() => {
    void id;
    driver.reload();
  });

  function openEdit() {
    const d = driver.data;
    form = {
      name: d.name,
      phone: d.phone ?? '',
      licenceNumber: d.licenceNumber,
      licenceExpiry: d.licenceExpiry,
      licenceCategory: d.licenceCategory,
      experienceYears: d.experienceYears ?? '',
      employment: d.employment,
      availability: d.availability,
      emergencyContact: { ...d.emergencyContact },
      notes: d.notes,
    };
    save.clear();
    message = null;
    edit = true;
  }

  const save = createAction(async () => {
    await api.updateDriver(id, {
      version: driver.data.version,
      name: form.name,
      phone: textOrNull(form.phone),
      licenceNumber: form.licenceNumber,
      licenceExpiry: form.licenceExpiry,
      licenceCategory: form.licenceCategory,
      experienceYears: numberOrNull(form.experienceYears),
      employment: form.employment,
      availability: form.availability,
      emergencyContact: form.emergencyContact,
      notes: form.notes,
    });
    edit = false;
    message = 'The driver details are saved.';
    await driver.reload();
  });
</script>

<Loadable resource={driver}>
  {#snippet children(d)}
    <PageHeading title={d.name} text={d.email}>
      <div class="flex flex-wrap items-center gap-2">
        <StatusBadge {...USER_STATUS[d.status]} />
        <StatusBadge
          {...EXPIRY_STATUS[d.licenceState]}
          label={t('Licence: {licenceState}', { licenceState: t(EXPIRY_STATUS[d.licenceState].label).toLowerCase() })}
        />
      </div>
    </PageHeading>

    <div class="space-y-5">
      {#if message}<Notice tone="good">{message}</Notice>{/if}
      {#if d.problems.length > 0}
        <Notice>
          <p class="font-medium">{t('Before this driver can drive a bus')}</p>
          <ul class="mt-1 list-disc pl-5">
            {#each d.problems as problem (problem)}<li>{problem}</li>{/each}
          </ul>
        </Notice>
      {/if}

      <div class="grid items-start gap-5 lg:grid-cols-2">
        <Card title={t('Details')}>
          {#snippet action()}
            {#if session.can('fleet.manage')}
              <Button onclick={() => (edit ? (edit = false) : openEdit())}>{edit ? 'Close' : 'Edit details'}</Button>
            {/if}
          {/snippet}
          {#if edit}
            <form
              class="space-y-4"
              onsubmit={(event) => {
                event.preventDefault();
                save.run();
              }}
            >
              <div class="grid gap-4 sm:grid-cols-2">
                <Field label={t('Name')} required maxlength="100" bind:value={form.name} error={save.field('name')} />
                <Field label={t('Phone (optional)')} type="tel" bind:value={form.phone} error={save.field('phone')} />
              </div>
              <DriverFields bind:form action={save} />
              {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
              <Button type="submit" kind="primary" busy={save.busy}>{t('Save driver')}</Button>
            </form>
          {:else}
            <dl class="grid gap-4 text-sm sm:grid-cols-2 [&_dd]:font-medium [&_dt]:text-muted">
              <div>
                <dt>{t('Phone')}</dt>
                <dd>{d.phone || 'Not given'}</dd>
              </div>
              <div>
                <dt>{t('Employment')}</dt>
                <dd>{labelIn(EMPLOYMENT_TYPES, d.employment)}</dd>
              </div>
              <div>
                <dt>{t('Availability')}</dt>
                <dd>{t(AVAILABILITY[d.availability]?.label) ?? d.availability}</dd>
              </div>
              <div>
                <dt>{t('Licence number')}</dt>
                <dd>{d.licenceNumber}</dd>
              </div>
              <div>
                <dt>{t('Licence valid until')}</dt>
                <dd>{formatDate(d.licenceExpiry)}</dd>
              </div>
              <div>
                <dt>{t('Licence category')}</dt>
                <dd>{d.licenceCategory || 'Not given'}</dd>
              </div>
              <div>
                <dt>{t('Experience')}</dt>
                <dd>{d.experienceYears !== null ? `${d.experienceYears} years` : 'Not given'}</dd>
              </div>
              <div>
                <dt>{t('Emergency contact')}</dt>
                <dd>
                  {d.emergencyContact.name || 'Not given'}
                  {#if d.emergencyContact.phone}<span class="block font-normal">{d.emergencyContact.phone}</span>{/if}
                </dd>
              </div>
              {#if d.notes}<div class="sm:col-span-2">
                  <dt>{t('Notes')}</dt>
                  <dd class="font-normal">{d.notes}</dd>
                </div>{/if}
            </dl>
          {/if}
        </Card>

        <Card title={t('Bus and account')}>
          {#snippet action()}
            {#if session.can('users.read')}<Button href="#/users/{d.userId}">{t('Login account')}</Button>{/if}
          {/snippet}
          {#if d.bus}
            <a class="font-medium text-brand-700 underline" href="#/buses/{d.bus.id}">{d.bus.name}</a>
            <p class="mt-1 text-sm text-muted">{d.bus.registrationNumber}</p>
          {:else}
            <p class="text-sm text-muted">{t('This driver is not assigned to a bus. Assign one from the page of the bus.')}</p>
          {/if}
          {#if session.can('users.manage')}
            <p class="mt-4 text-sm text-muted">
              {t(
                'To deactivate or reactivate this driver, open the login account. A driver who is deactivated gives up the bus.',
              )}
            </p>
          {/if}
        </Card>
      </div>
    </div>
  {/snippet}
</Loadable>
