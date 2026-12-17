<script>
  import GraduationCap from '@lucide/svelte/icons/graduation-cap';
  import Message from './Message.svelte';

  let { user } = $props();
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
            {#each [['Morning pickup', child.morning], ['Evening drop-off', child.evening]] as [label, service] (label)}
              <div>
                <dt class="inline text-muted">{label}:</dt>
                <dd class="inline">{!service.enabled ? 'Not used' : (service.stop?.name ?? 'Location not chosen yet')}</dd>
              </div>
            {/each}
          </dl>
          <p class="mt-3 text-sm text-muted">Buses and live positions are not available yet.</p>
        </div>
      </li>
    {/each}
  </ul>
{/if}
