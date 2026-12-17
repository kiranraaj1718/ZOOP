<script>
  import { formatDate } from '../utils/format.js';
  import Card from './Card.svelte';
  import Message from './Message.svelte';

  let { user } = $props();
  const { profile } = $derived(user);
  const daysLeft = $derived(profile && Math.floor((Date.parse(profile.licenceExpiry) - Date.now()) / 86_400_000));
</script>

<div class="space-y-6">
  <Message title="No trips today" text="Trips that are assigned to you will appear here." />
  {#if profile}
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
  {/if}
</div>
