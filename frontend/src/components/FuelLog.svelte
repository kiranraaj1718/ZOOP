<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import Field from './Field.svelte';
  import Notice from './Notice.svelte';
  import { api } from '../services/api.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDate, formatMoney, todayIso } from '../utils/format.js';

  /**
   * Fill-ups and odometer readings of one bus (add-fleet-compliance-operations). The measured km per unit is
   * shown next to the stated figure that the estimates use; each is labelled.
   */
  let { busId } = $props();
  let data = $state(null);
  let failed = $state(null);
  let error = $state(null);
  let busy = $state(false);
  const fresh = () => ({ kind: 'fill', date: todayIso(), odometerKm: '', quantity: '', cost: '' });
  let form = $state(fresh());

  async function load() {
    try {
      data = await api.fuel(busId);
      failed = null;
    } catch (reason) {
      failed = reason.message;
    }
  }
  $effect(() => {
    void busId;
    load();
  });

  async function save(event) {
    event.preventDefault();
    busy = true;
    error = null;
    try {
      const number = (text) => (String(text).trim() === '' ? null : Number(text));
      data = await api.addFuel(busId, {
        ...{ kind: form.kind, date: form.date, odometerKm: number(form.odometerKm) },
        ...(form.kind === 'fill' && { quantity: number(form.quantity), cost: number(form.cost) }),
      });
      form = fresh();
    } catch (reason) {
      error = reason.message;
    } finally {
      busy = false;
    }
  }
</script>

<Card title={t('Fuel and odometer')}>
  {#if failed}
    <Notice tone="bad">{t('The fuel records could not be loaded. {failed}', { failed })}</Notice>
  {:else if !data}
    <p class="text-sm text-muted">{t('Loading…')}</p>
  {:else}
    <dl class="mb-4 grid gap-2 text-sm sm:grid-cols-2">
      <div>
        <dt class="text-muted">{t('Measured, between fill-ups')}</dt>
        <dd class="font-medium">
          {data.measuredKmPerUnit ? `${data.measuredKmPerUnit} km per ${data.unit}` : 'Needs two fill-ups'}
        </dd>
      </div>
      <div>
        <dt class="text-muted">{t('Stated for the bus (used for estimates)')}</dt>
        <dd class="font-medium">{data.statedKmPerUnit ? `${data.statedKmPerUnit} km per ${data.unit}` : 'Not stated'}</dd>
      </div>
    </dl>
    {#if session.can('fleet.manage')}
      <form class="mb-4 grid items-end gap-3 sm:grid-cols-3" onsubmit={save}>
        <Field
          label={t('Record')}
          options={[
            { value: 'fill', label: 'Fill-up' },
            { value: 'reading', label: 'Odometer reading only' },
          ]}
          bind:value={form.kind}
        />
        <Field label={t('Day')} type="date" required max={todayIso()} bind:value={form.date} />
        <Field label={t('Odometer (km)')} type="number" required min="0" step="1" bind:value={form.odometerKm} />
        {#if form.kind === 'fill'}
          <Field
            label={t('Quantity ({unit})', { unit: data.unit })}
            type="number"
            required
            min="0.1"
            step="0.1"
            bind:value={form.quantity}
          />
          <Field label={t('Cost (₹, optional)')} type="number" min="0" step="1" bind:value={form.cost} />
        {/if}
        <div><Button kind="primary" type="submit" {busy}>{t('Save')}</Button></div>
      </form>
      {#if error}<div class="mb-3"><Notice tone="bad">{error}</Notice></div>{/if}
    {/if}
    {#if data.items.length === 0}
      <p class="text-sm text-muted">{t('Nothing recorded yet.')}</p>
    {:else}
      <ul class="divide-y divide-line text-sm" aria-label={t('Fuel and odometer records')}>
        {#each data.items.slice(0, 20) as item (item.id)}
          <li class="flex flex-wrap justify-between gap-2 py-2">
            <span>
              <span class="font-medium">{formatDate(item.date)}</span>
              {t('· {odometerKm} km', { odometerKm: item.odometerKm })}
              {#if item.kind === 'fill'}· {item.quantity}
                {data.unit}{item.cost !== null ? ` · ${formatMoney(item.cost)}` : ''}{:else}· reading{/if}
            </span>
            <span class="text-muted">{item.by}</span>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</Card>
