<script>
  import { formatDate, todayIso } from '../utils/format.js';
  import { AVAILABILITY } from '../utils/labels.js';
  import Card from './Card.svelte';
  import Message from './Message.svelte';
  import StatusBadge from './StatusBadge.svelte';

  let { user } = $props();
  const { profile } = $derived(user);
  const daysLeft = $derived(profile && Math.round((Date.parse(profile.licenceExpiry) - Date.parse(todayIso())) / 86_400_000));
</script>

<div class="space-y-6">
  <Message title="Trips are not available yet" text="Trips that are assigned to you will appear here in a later version." />
  {#if profile}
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
