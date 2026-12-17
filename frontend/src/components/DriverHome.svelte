<script>
  import { formatClock, formatDate, todayIso } from '../utils/format.js';
  import { AVAILABILITY, DIRECTION, shortDays } from '../utils/labels.js';
  import Card from './Card.svelte';
  import Message from './Message.svelte';
  import StatusBadge from './StatusBadge.svelte';

  let { user } = $props();
  const { profile } = $derived(user);
  const datesOf = ({ from, to }) =>
    [from > todayIso() && `from ${formatDate(from)}`, to && `until ${formatDate(to)}`].filter(Boolean);
  const daysLeft = $derived(profile && Math.round((Date.parse(profile.licenceExpiry) - Date.parse(todayIso())) / 86_400_000));
</script>

<div class="space-y-6">
  {#if profile}
    <Card title="Your routes">
      <ul class="divide-y divide-line text-sm">
        {#each profile.trips as trip, index (index)}
          <li class="flex flex-wrap justify-between gap-2 py-2.5">
            <span>
              <span class="font-medium">{trip.route}</span>
              <span class="block text-muted">{DIRECTION[trip.direction].long}, {trip.stops} locations</span>
            </span>
            <span class="sm:text-right">
              {formatClock(trip.start)} to {formatClock(trip.end)}
              <span class="block text-muted">{[shortDays(trip.operatingDays), ...datesOf(trip)].join(', ')}</span>
            </span>
          </li>
        {:else}<li class="text-muted">You are not planned for a route.</li>{/each}
      </ul>
      <p class="mt-3 text-sm text-muted">These are planned times. Starting a trip is not available yet.</p>
    </Card>
    <div class="grid items-start gap-6 lg:grid-cols-2">
      <Card title="Your bus">
        {#snippet action()}<StatusBadge {...AVAILABILITY[profile.availability]} />{/snippet}
        {#if profile.bus}
          <p class="font-medium">{profile.bus.name}</p>
          <p class="text-sm text-muted">{profile.bus.registrationNumber}</p>
        {:else}
          <p class="text-sm text-muted">No bus is assigned to you.</p>
        {/if}
      </Card>
      <Card title="Driving licence">
        <dl class="grid gap-4 sm:grid-cols-2">
          <div>
            <dt class="text-sm text-muted">Number</dt>
            <dd class="font-medium">{profile.licenceNumber}</dd>
          </div>
          <div>
            <dt class="text-sm text-muted">Valid until</dt>
            <dd class={['font-medium', daysLeft < 30 && 'text-bad-700']}>
              {formatDate(profile.licenceExpiry)}{daysLeft < 0 ? ' (expired)' : daysLeft < 30 ? ' (expires soon)' : ''}
            </dd>
          </div>
        </dl>
      </Card>
    </div>
    <p class="text-sm text-muted">The transport office keeps these details. Please tell them if something is wrong.</p>
  {:else}
    <Message title="Your driver details are missing" text="Please ask the transport office to add them." />
  {/if}
</div>
