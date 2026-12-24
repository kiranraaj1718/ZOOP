<script>
  import Siren from '@lucide/svelte/icons/siren';
  import { api } from '../services/api.js';
  import { onMessage, stayConnected } from '../services/live.js';
  import { formatHour } from '../utils/format.js';
  import { INCIDENT_LABEL } from '../utils/labels.js';
  import Button from './Button.svelte';

  /**
   * Urgent safety alerts nobody has acknowledged yet, on every office page (add-student-safety-alerts). It stays
   * until someone acknowledges: an SOS must not be missed because the person was on another page. Acknowledging
   * tells the others that someone is on it. The family message is sent from the trip page, when the office decides to.
   */
  let active = $state([]);
  // Not acknowledged yet: shown large. Acknowledged but not resolved (a child may still be missing): one line each.
  const items = $derived(active.filter((item) => !item.acknowledgedAt));
  const handling = $derived(active.filter((item) => item.acknowledgedAt));
  let error = $state('');
  let busy = $state('');

  async function load() {
    try {
      active = (await api.incidents({ urgent: 'active' })).items;
      error = '';
    } catch (reason) {
      // Never hide that alerts could not be checked.
      error = reason.code === 'UNREACHABLE' ? 'Urgent alerts cannot be checked: no connection.' : reason.message;
    }
  }
  async function act(item, work) {
    if (busy) return;
    busy = item.id;
    try {
      await work();
      await load();
    } catch (reason) {
      error = reason.message;
    } finally {
      busy = '';
    }
  }
  $effect(() => {
    load();
    const timer = setInterval(load, 30_000);
    const stops = [stayConnected(), onMessage((event) => ['notification', 'resync'].includes(event) && load())];
    return () => {
      clearInterval(timer);
      stops.forEach((stop) => stop());
    };
  });
  const DELIVERY = { not_delivered: 'Nobody was reached', delivered: '', pending: '' };
</script>

{#if active.length > 0 || error}
  <section aria-label="Urgent alerts" class="mb-6 space-y-2">
    {#if error}<p role="status" class="rounded-lg bg-bad-50 p-3 text-sm font-semibold text-bad-700">{error}</p>{/if}
    <div role="alert" class="space-y-2">
      {#each items as item (item.id)}
        <div class="rounded-xl border-2 border-bad-700 bg-bad-50 p-4">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="flex items-center gap-2 text-lg font-bold text-bad-700">
                <Siren size={20} aria-hidden="true" />{INCIDENT_LABEL[item.type] ?? item.type}
                <span class="text-sm font-medium text-ink">at {formatHour(item.reportedAt)}</span>
              </p>
              <p class="mt-1">
                {item.trip?.route ?? 'A trip'}{item.bus ? ` · ${item.bus.name}` : ''}{item.driver?.name
                  ? ` · driver ${item.driver.name}`
                  : ''}
              </p>
              {#if item.driver?.phone}
                <a
                  href="tel:{item.driver.phone}"
                  class="mt-1 inline-flex min-h-11 items-center font-semibold text-bad-700 underline"
                >
                  Call the driver: {item.driver.phone}
                </a>
              {/if}
              {#if item.description}<p class="mt-1 text-sm">{item.description}</p>{/if}
              {#if DELIVERY[item.delivery]}<p class="mt-1 text-sm font-semibold text-bad-700">{DELIVERY[item.delivery]}.</p>{/if}
              {#if item.escalations.length > 0}
                <p class="mt-1 text-sm">
                  Escalated to {item.escalations
                    .map((step) => (step.level === 'officials' ? 'school officials' : 'Super Admin'))
                    .join(' and ')}.
                </p>
              {/if}
            </div>
            <div class="flex flex-wrap gap-2">
              <Button kind="danger" busy={busy === item.id} onclick={() => act(item, () => api.acknowledgeIncident(item.id))}>
                I am handling this
              </Button>
              {#if item.trip}<Button href="#/trips/{item.trip.id}">Open the trip</Button>{/if}
            </div>
          </div>
        </div>
      {/each}
    </div>
    {#if handling.length > 0}
      <ul class="rounded-xl border border-bad-700 bg-white p-3 text-sm" aria-label="Safety incidents not resolved yet">
        {#each handling as item (item.id)}
          <li class="flex flex-wrap items-center justify-between gap-2 py-1">
            <span>
              <strong>{INCIDENT_LABEL[item.type] ?? item.type}</strong>, {item.trip?.route ?? 'a trip'}: being handled by
              {item.acknowledgedBy || 'the office'}, not resolved yet.
            </span>
            {#if item.trip}<Button href="#/trips/{item.trip.id}">Open the trip</Button>{/if}
          </li>
        {/each}
      </ul>
    {/if}
    <p class="text-xs text-muted">Bell assists the transport office. It does not guarantee that every danger is noticed.</p>
  </section>
{/if}
