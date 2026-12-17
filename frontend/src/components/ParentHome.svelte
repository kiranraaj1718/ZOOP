<script>
  import GraduationCap from '@lucide/svelte/icons/graduation-cap';
  import { formatClock, formatDate } from '../utils/format.js';
  import { shortDays } from '../utils/labels.js';
  import Message from './Message.svelte';

  let { user } = $props();
  function seatText(seat) {
    if (!seat) return 'No seat on a bus yet';
    return [
      seat.bus && `${seat.bus.name} (${seat.bus.registrationNumber})`,
      seat.time !== null && `about ${formatClock(seat.time)}`,
      shortDays(seat.operatingDays),
      seat.state === 'upcoming' && `from ${formatDate(seat.from)}`,
      seat.state === 'suspended' && 'break at the moment',
    ]
      .filter(Boolean)
      .join(', ');
  }
  const children = $derived(user.profile?.children ?? []);
</script>

<h2 class="mb-3 font-semibold">{children.length === 1 ? 'Your child' : 'Your children'}</h2>
{#if children.length === 0}
  <Message
    title="No children linked yet"
    text="Please ask the school's transport office to link your children to this account."
  />
{:else}
  <ul class="grid gap-4 sm:grid-cols-2">
    {#each children as child (child.id)}
      <li class="flex items-start gap-4 rounded-xl border border-line bg-white p-5">
        <GraduationCap size={26} class="shrink-0 text-brand-600" aria-hidden="true" />
        <div>
          <h3 class="font-semibold">{child.name}</h3>
          <p class="text-sm text-muted">Class {child.class}, section {child.section}</p>
          <dl class="mt-3 space-y-1.5 text-sm">
            {#each [['Morning pickup', child.morning, child.morningSeat], ['Evening drop-off', child.evening, child.eveningSeat]] as [label, service, seat] (label)}
              <div>
                <dt class="inline text-muted">{label}:</dt>
                <dd class="inline">{!service.enabled ? 'Not used' : (service.stop?.name ?? 'Location not chosen yet')}</dd>
                {#if service.enabled}<dd class="text-muted">{seatText(seat)}</dd>{/if}
              </div>
            {/each}
          </dl>
          <p class="mt-3 text-sm text-muted">Times are planned. Live positions are not available yet.</p>
        </div>
      </li>
    {/each}
  </ul>
{/if}
