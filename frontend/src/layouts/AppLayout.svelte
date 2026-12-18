<script>
  import Bell from '@lucide/svelte/icons/bell';
  import BusFront from '@lucide/svelte/icons/bus-front';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import CircleUserRound from '@lucide/svelte/icons/circle-user-round';
  import LogOut from '@lucide/svelte/icons/log-out';
  import Menu from '@lucide/svelte/icons/menu';
  import UserRound from '@lucide/svelte/icons/user-round';
  import X from '@lucide/svelte/icons/x';
  import { push, router } from 'svelte-spa-router';
  import Notice from '../components/Notice.svelte';
  import Popover from '../components/Popover.svelte';
  import { menuFor } from '../routes.js';
  import { createAction } from '../stores/action.svelte.js';
  import { session } from '../stores/session.svelte.js';

  let { children } = $props();

  const { user } = $derived(session);
  const links = $derived(menuFor(user));
  const groups = $derived.by(() => {
    const grouped = [];
    for (const link of links) {
      const last = grouped.at(-1);
      if (last && last.name === link.group) last.items.push(link);
      else grouped.push({ name: link.group, items: [link] });
    }
    return grouped;
  });
  /** On a phone, parents reach their pages with the thumb. The full menu stays at the top. */
  const quick = $derived(user.portal === 'parent' ? links.filter((link) => link.path === '/' || link.short) : []);
  let menuOpen = $state(false);
  let main = $state();

  const isCurrent = (path) => router.location === path || (path !== '/' && router.location.startsWith(`${path}/`));
  const logout = createAction(async () => {
    await session.logout();
    push('/'); // The next person starts at the beginning, not on this page.
  });
  const item = 'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm hover:bg-brand-50';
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
  <div class="bg-brand-900 text-white md:sticky md:top-0 md:h-screen md:overflow-y-auto">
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
      {#each groups as { name, items } (name)}
        {#if name}<p class="px-3 pt-4 pb-1 text-xs font-semibold tracking-wide text-white/65 uppercase">{name}</p>{/if}
        <ul class="space-y-1">
          {#each items as { path, label, icon: Icon } (path)}
            <li>
              <a
                href="#{path}"
                aria-current={isCurrent(path) ? 'page' : undefined}
                class={[
                  'flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm',
                  isCurrent(path) ? 'bg-white/15 font-semibold' : 'text-white/85 hover:bg-white/10',
                ]}
                onclick={() => (menuOpen = false)}
              >
                <Icon size={18} aria-hidden="true" />
                {label}
              </a>
            </li>
          {/each}
        </ul>
      {/each}
    </nav>
  </div>

  <div class="min-w-0">
    <header class="flex items-center justify-between gap-3 border-b border-line bg-white px-4 py-1.5 md:px-8">
      {#if user.environment === 'simulation'}
        <p class="rounded-full bg-warn-50 px-3 py-1 text-sm font-medium text-warn-700">Simulated data</p>
      {:else}<span></span>{/if}
      <div class="flex items-center gap-1">
        <Popover label="Notifications">
          {#snippet button()}<Bell size={20} aria-hidden="true" />{/snippet}
          <p class="px-3 py-2 text-sm font-semibold">Notifications</p>
          {#if user.portal === 'parent'}
            <p class="px-3 pb-2 text-sm text-muted">
              Messages about the bus are not sent yet. Live Tracking shows how it is doing.
            </p>
            <a href="#/preferences" class={item}>What you will be told</a>
          {:else}
            <p class="px-3 pb-2 text-sm text-muted">There are no notifications.</p>
          {/if}
        </Popover>
        <Popover>
          {#snippet button()}
            <CircleUserRound size={22} class="text-brand-700" aria-hidden="true" />
            <span class="sr-only">Account menu for</span>
            <span class="max-w-40 truncate text-sm font-medium max-sm:sr-only">{user.name}</span>
            <ChevronDown size={16} aria-hidden="true" />
          {/snippet}
          {#snippet children(close)}
            <div class="border-b border-line px-3 pt-1 pb-3 text-sm">
              <p class="font-semibold break-words">{user.name}</p>
              <p class="text-muted">{user.role.name}</p>
            </div>
            <a href="#/account" class={item} onclick={close}><UserRound size={18} aria-hidden="true" />My account</a>
            <button type="button" class={item} disabled={logout.busy} onclick={() => logout.run()}>
              <LogOut size={18} aria-hidden="true" />Log out
            </button>
            {#if logout.error}<Notice tone="bad">You are still logged in. {logout.error.message}</Notice>{/if}
          {/snippet}
        </Popover>
      </div>
    </header>

    <main bind:this={main} tabindex="-1" class={['px-4 py-6 outline-none md:px-8 md:py-8', quick.length > 0 && 'max-md:pb-28']}>
      <div class="mx-auto max-w-6xl">{@render children()}</div>
    </main>
  </div>
</div>

{#if quick.length > 0}
  <nav
    aria-label="Quick menu"
    class="fixed inset-x-0 bottom-0 z-[1100] border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
  >
    <ul class="grid grid-cols-5">
      {#each quick as { path, label, short, icon: Icon } (path)}
        <li>
          <a
            href="#{path}"
            aria-current={isCurrent(path) ? 'page' : undefined}
            class={[
              'flex min-h-16 flex-col items-center justify-center gap-1 text-xs',
              isCurrent(path) ? 'font-semibold text-brand-700' : 'text-muted',
            ]}
            onclick={() => (menuOpen = false)}
          >
            <Icon size={22} aria-hidden="true" />
            {short ?? label}
          </a>
        </li>
      {/each}
    </ul>
  </nav>
{/if}
