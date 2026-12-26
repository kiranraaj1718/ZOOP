<script>
  import { t } from '../i18n/index.svelte.js';
  import BusFields from '../components/BusFields.svelte';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import CheckboxField from '../components/CheckboxField.svelte';
  import Field from '../components/Field.svelte';
  import BusAttendant from '../components/BusAttendant.svelte';
  import FuelLog from '../components/FuelLog.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDate, formatMoney } from '../utils/format.js';
  import {
    BUS_STATES,
    BUS_STATUS,
    EXPIRY_STATUS,
    FUEL_TYPES,
    labelIn,
    MAINTENANCE_STATUS,
    MAINTENANCE_TYPES,
    VEHICLE_TYPES,
  } from '../utils/labels.js';
  import { numberOrNull, optionList, readAll } from '../utils/options.js';

  let { params } = $props();
  const id = $derived(params.id);

  const bus = createResource(() => api.bus(id));
  const maintenance = createResource(() => api.maintenance({ busId: id, limit: 20 }));
  const drivers = createResource(async () =>
    session.can('fleet.manage') && session.can('drivers.read') ? await readAll((page) => api.drivers({ page, limit: 100 })) : [],
  );
  let edit = $state(false);
  let form = $state({});
  let stateForm = $state({ state: '', reason: '' });
  let driverForm = $state({ driverId: '', move: false });
  let message = $state(null);

  $effect(() => {
    void id;
    bus.reload();
    maintenance.reload();
    if (session.can('fleet.manage') && session.can('drivers.read')) drivers.reload();
  });
  $effect(() => {
    if (bus.data) {
      stateForm.state = BUS_STATES.find(({ value }) => !isState(bus.data, value)).value;
      driverForm.driverId = bus.data.driver?.id ?? '';
    }
  });

  function openEdit() {
    const b = bus.data;
    form = {
      ...{
        code: b.code,
        name: b.name,
        registrationNumber: b.registrationNumber,
        capacity: b.capacity,
        vehicleType: b.vehicleType,
        fuelType: b.fuelType,
        manufacturer: b.manufacturer,
        model: b.model,
        year: b.year ?? '',
        kmPerUnit: b.kmPerUnit ?? '',
        insuranceExpiry: b.insuranceExpiry,
        fitnessExpiry: b.fitnessExpiry,
        registrationExpiry: b.registrationExpiry,
        notes: b.notes,
      },
    };
    save.clear();
    message = null;
    edit = true;
  }

  const save = createAction(async () => {
    await api.updateBus(id, {
      version: bus.data.version,
      ...{
        code: form.code,
        name: form.name,
        registrationNumber: form.registrationNumber,
        capacity: Number(form.capacity),
        vehicleType: form.vehicleType,
        fuelType: form.fuelType,
        manufacturer: form.manufacturer,
        model: form.model,
        year: numberOrNull(form.year),
        kmPerUnit: numberOrNull(form.kmPerUnit),
        insuranceExpiry: form.insuranceExpiry,
        fitnessExpiry: form.fitnessExpiry,
        registrationExpiry: form.registrationExpiry,
        notes: form.notes,
      },
    });
    edit = false;
    message = 'The bus details are saved.';
    await bus.reload();
  });

  const changeState = createAction(async () => {
    await api.setBusState(id, { version: bus.data.version, state: stateForm.state, reason: stateForm.reason });
    stateForm.reason = '';
    message = 'The bus status is changed.';
    await Promise.all([bus.reload(), maintenance.reload()]);
  });

  const assignDriver = createAction(async () => {
    await api.setBusDriver(id, {
      version: bus.data.version,
      driverId: driverForm.driverId || null,
      move: driverForm.move,
    });
    message = 'The driver is saved.';
    await Promise.all([bus.reload(), drivers.reload()]);
  });

  /** "Assigned" is an available bus with a driver. */
  const isState = (item, state) => item.status === state || (item.status === 'assigned' && state === 'available');
</script>

<Loadable resource={bus}>
  {#snippet children(b)}
    <PageHeading title={b.name} text="{b.code} · {b.registrationNumber}">
      <StatusBadge {...BUS_STATUS[b.status]} />
    </PageHeading>

    <div class="space-y-5">
      {#if message}<Notice tone="good">{message}</Notice>{/if}
      {#if b.problems.length > 0}
        <Notice>
          <p class="font-medium">{t('Before this bus can be used')}</p>
          <ul class="mt-1 list-disc pl-5">
            {#each b.problems as problem (problem)}<li>{problem}</li>{/each}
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
              <BusFields bind:form action={save} />
              {#if save.error}<Notice tone="bad">{save.error.message}</Notice>{/if}
              <Button type="submit" kind="primary" busy={save.busy}>{t('Save bus')}</Button>
            </form>
          {:else}
            <dl class="grid gap-4 text-sm sm:grid-cols-2 [&_dd]:font-medium [&_dt]:text-muted">
              <div>
                <dt>{t('Seats')}</dt>
                <dd>{b.capacity}</dd>
              </div>
              <div>
                <dt>{t('Type')}</dt>
                <dd>{labelIn(VEHICLE_TYPES, b.vehicleType)}, {labelIn(FUEL_TYPES, b.fuelType).toLowerCase()}</dd>
              </div>
              <div>
                <dt>{t('Manufacturer')}</dt>
                <dd>{b.manufacturer || 'Not given'}</dd>
              </div>
              <div>
                <dt>{t('Model')}</dt>
                <dd>{b.model || 'Not given'}</dd>
              </div>
              <div>
                <dt>{t('Year')}</dt>
                <dd>{b.year ?? 'Not given'}</dd>
              </div>
              <div>
                <dt>{t('Kilometres per litre, kg or kWh')}</dt>
                <dd>{b.kmPerUnit ?? 'Not given'}</dd>
              </div>
              {#if b.notes}<div class="sm:col-span-2">
                  <dt>{t('Notes')}</dt>
                  <dd class="font-normal">{b.notes}</dd>
                </div>{/if}
            </dl>
          {/if}
        </Card>

        <Card title={t('Documents')}>
          <ul class="divide-y divide-line text-sm">
            {#each [['Insurance', b.insuranceExpiry, b.insuranceState], ['Fitness certificate', b.fitnessExpiry, b.fitnessState], ['Registration', b.registrationExpiry, b.registrationState]] as [label, date, state] (label)}
              <li class="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span><span class="block font-medium">{label}</span>{formatDate(date)}</span>
                <StatusBadge {...EXPIRY_STATUS[state]} />
              </li>
            {/each}
          </ul>
        </Card>

        <FuelLog busId={id} />

        <BusAttendant bus={b} onsaved={() => bus.reload()} />

        <Card title={t('Driver')}>
          {#if b.driver && !session.can('fleet.manage')}
            <a class="font-medium text-brand-700 underline" href="#/drivers/{b.driver.id}">{b.driver.name}</a>
          {:else if session.can('fleet.manage')}
            {#if !session.can('drivers.read')}
              <p class="text-sm text-muted">{t('You need permission to view drivers before assigning one.')}</p>
            {:else}
              <form
                class="space-y-4"
                onsubmit={(event) => {
                  event.preventDefault();
                  assignDriver.run();
                }}
              >
                <Field
                  label={t('Driver')}
                  options={[
                    { value: '', label: 'No driver' },
                    ...optionList(
                      (drivers.data ?? []).filter((driver) => driver.status !== 'inactive'),
                      (driver) => (driver.problems.length > 0 ? `${driver.name} (${driver.problems.join('; ')})` : driver.name),
                    ),
                  ]}
                  bind:value={driverForm.driverId}
                  error={assignDriver.field('driverId')}
                />
                {#if b.driver && b.driver.id !== driverForm.driverId}
                  <p class="text-sm text-muted">{t('Current driver: {driver}', { driver: b.driver.name })}</p>
                {/if}
                <CheckboxField
                  label={t('Take the driver from another bus if needed')}
                  hint={t('Without this, a driver who already drives another bus is refused.')}
                  bind:checked={driverForm.move}
                />
                {#if assignDriver.error}<Notice tone="bad">{assignDriver.error.message}</Notice>{/if}
                <Button type="submit" busy={assignDriver.busy}>{t('Save driver')}</Button>
              </form>
            {/if}
          {:else}
            <p class="text-muted">{t('No driver is assigned.')}</p>
          {/if}
        </Card>

        {#if session.can('fleet.manage') && b.status === 'maintenance'}
          <Card title={t('Status')}>
            <p class="text-sm text-muted">
              {t('This bus is under maintenance. It becomes available when its')}
              <a class="text-brand-700 underline" href="#/maintenance?busId={b.id}">{t('maintenance record')}</a>
              {t('is completed or cancelled.')}
            </p>
          </Card>
        {:else if session.can('fleet.manage')}
          <Card title={t('Status')}>
            <form
              class="space-y-4"
              onsubmit={(event) => {
                event.preventDefault();
                changeState.run();
              }}
            >
              <Field
                label={t('New status')}
                options={BUS_STATES.filter(({ value }) => !isState(b, value))}
                bind:value={stateForm.state}
                error={changeState.field('state')}
              />
              <Field
                label={t('Reason')}
                required
                maxlength="200"
                hint={t('Saved in the audit log.')}
                bind:value={stateForm.reason}
                error={changeState.field('reason')}
              />
              {#if changeState.error}<Notice tone="bad">{changeState.error.message}</Notice>{/if}
              <Button type="submit" busy={changeState.busy}>{t('Change status')}</Button>
            </form>
          </Card>
        {/if}
      </div>

      <Card title={t('Maintenance')}>
        {#snippet action()}<a class="text-sm font-medium text-brand-700 underline" href="#/maintenance?busId={b.id}">
            {t('Open maintenance')}
          </a>{/snippet}
        <Loadable resource={maintenance} rows={2}>
          {#snippet children({ items })}
            {#if items.length === 0}
              <p class="text-sm text-muted">{t('No maintenance records for this bus.')}</p>
            {:else}
              <ul class="divide-y divide-line text-sm">
                {#each items as record (record.id)}
                  <li class="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span>
                      <span class="font-medium">{labelIn(MAINTENANCE_TYPES, record.type)}</span>
                      <span class="block text-muted">{record.description}</span>
                      <span class="block text-muted">
                        {formatDate(record.startDate)}{record.expectedEnd ? ` to ${formatDate(record.expectedEnd)}` : ''}
                        {record.cost !== null ? ` · ${formatMoney(record.cost)}` : ''}
                      </span>
                    </span>
                    <StatusBadge {...MAINTENANCE_STATUS[record.status]} />
                  </li>
                {/each}
              </ul>
            {/if}
          {/snippet}
        </Loadable>
      </Card>
    </div>
  {/snippet}
</Loadable>
