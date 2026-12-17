<script>
  import Clock from '@lucide/svelte/icons/clock';
  import Card from './Card.svelte';

  const LATER = ['Trips and attendance', 'Live bus positions and arrival times', 'Automatic route optimisation', 'Notifications'];
</script>

<Card title="Not available yet">
  <p class="mb-3 text-sm text-muted">These parts are planned. They do not work yet, and no figures are shown for them.</p>
  <ul class="space-y-2 text-sm text-muted">
    {#each LATER as name (name)}
      <li class="flex items-center gap-2.5"><Clock size={16} class="shrink-0" aria-hidden="true" />{name}</li>
    {/each}
  </ul>
</Card>
