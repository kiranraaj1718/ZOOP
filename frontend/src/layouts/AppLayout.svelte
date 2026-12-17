<script>
  import Activity from '@lucide/svelte/icons/activity';
  import BusFront from '@lucide/svelte/icons/bus-front';
  import MapIcon from '@lucide/svelte/icons/map';
  import Menu from '@lucide/svelte/icons/menu';
  import X from '@lucide/svelte/icons/x';
  import { router } from 'svelte-spa-router';

  let { children } = $props();

  const links = [
    { path: '/', label: 'System status', icon: Activity },
    { path: '/map', label: 'City map', icon: MapIcon },
  ];

  let menuOpen = $state(false);
  let main = $state();
</script>

<svelte:window onkeydown={(event) => event.key === 'Escape' && (menuOpen = false)} />

<!-- A button rather than a link, because links that start with # change the page in this application. -->
<button
  class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[2000] focus:rounded focus:bg-white focus:px-4 focus:py-2"
  onclick={() => main.focus()}
>
  Skip to content
</button>

<div class="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
  <header class="bg-brand-900 text-white md:sticky md:top-0 md:h-screen">
    <div class="flex items-center justify-between px-4 py-3 md:px-5 md:py-5">
      <span class="flex items-center gap-2.5 font-semibold">
        <BusFront size={22} aria-hidden="true" />
        School Transport
      </span>
      <button
        class="grid size-11 place-items-center rounded-lg hover:bg-white/10 md:hidden"
        aria-expanded={menuOpen}
        aria-controls="main-menu"
        onclick={() => (menuOpen = !menuOpen)}
      >
        {#if menuOpen}<X aria-hidden="true" />{:else}<Menu aria-hidden="true" />{/if}
        <span class="sr-only">{menuOpen ? 'Close menu' : 'Open menu'}</span>
      </button>
    </div>
    <nav id="main-menu" aria-label="Main" class={['px-3 pb-3 md:block', !menuOpen && 'hidden']}>
      <ul class="space-y-1">
        {#each links as { path, label, icon: Icon } (path)}
          {@const current = router.location === path}
          <li>
            <a
              href="#{path}"
              aria-current={current ? 'page' : undefined}
              class={[
                'flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm',
                current ? 'bg-white/15 font-semibold' : 'text-white/85 hover:bg-white/10',
              ]}
              onclick={() => (menuOpen = false)}
            >
              <Icon size={18} aria-hidden="true" />
              {label}
            </a>
          </li>
        {/each}
      </ul>
    </nav>
  </header>

  <main bind:this={main} tabindex="-1" class="min-w-0 px-4 py-6 outline-none md:px-8 md:py-8">
    <div class="mx-auto max-w-6xl">{@render children()}</div>
  </main>
</div>
