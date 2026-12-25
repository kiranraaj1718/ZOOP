<script>
  import { t } from '../i18n/index.svelte.js';
  import BusFront from '@lucide/svelte/icons/bus-front';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import CircleUserRound from '@lucide/svelte/icons/circle-user-round';
  import LogOut from '@lucide/svelte/icons/log-out';
  import Menu from '@lucide/svelte/icons/menu';
  import UserRound from '@lucide/svelte/icons/user-round';
  import X from '@lucide/svelte/icons/x';
  import { push, router } from 'svelte-spa-router';
  import LanguageSwitch from '../components/LanguageSwitch.svelte';
  import ModuleTabs from '../components/ModuleTabs.svelte';
  import Notice from '../components/Notice.svelte';
  import NotificationBell from '../components/NotificationBell.svelte';
  import Popover from '../components/Popover.svelte';
  import UrgentBanner from '../components/UrgentBanner.svelte';
  import { menuFor, quickFor, sectionFor } from '../routes.js';
  import { createAction } from '../stores/action.svelte.js';
  import { cityStore } from '../stores/city.svelte.js';
  import { session } from '../stores/session.svelte.js';

  let { children } = $props();

  const { user } = $derived(session);
  const links = $derived(menuFor(user));
  const cityChoice = $derived(user.portal === 'admin' && cityStore.cities.length > 1);
  const section = $derived(sectionFor(user, router.location));
  const quick = $derived(quickFor(user));
  const activeModule = $derived(section?.module.id);
  let menuOpen = $state(false);
  let main = $state();

  const isQuickCurrent = (path) => section?.activeTab === path || (path === '/children' && section?.activeTab === '/records');
  const logout = createAction(async () => {
    await session.logout();
    push('/'); // The next person starts at the beginning, not on this page.
  });
  const item = 'flex min-h-11 w-full items-center gap-3 rounded-lg px-3 text-sm hover:bg-brand-50';
</script>

{#snippet citySelect()}
  <select
    aria-label={t('City')}
    class="min-h-9 rounded-lg border border-[#7b8c99] bg-white px-2.5 text-sm font-medium text-ink"
    value={cityStore.current}
    onchange={(event) => cityStore.set(event.currentTarget.value)}
  >
    {#each cityStore.cities as entry (entry.key)}
      <option value={entry.key}>{entry.name}</option>
    {/each}
  </select>
{/snippet}

<svelte:window onkeydown={(event) => event.key === 'Escape' && (menuOpen = false)} />

<!-- A button rather than a link, because links that start with # change the page in this application. -->
<button
  class="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[2000] focus:rounded focus:bg-white focus:px-4 focus:py-2"
  onclick={() => main.focus()}
>
  {t('Skip to content')}
</button>

<div class="min-h-screen print:block md:grid md:grid-cols-[15rem_1fr]">
  <div class="bg-brand-900 text-white print:hidden md:sticky md:top-0 md:h-screen md:overflow-y-auto">
    <div class="flex items-center justify-between px-4 py-3 md:px-5 md:py-5">
      <span class="flex items-center gap-2.5 font-semibold">
        <BusFront size={22} aria-hidden="true" />
        {t('School Transport')}
      </span>
      <button
        class="grid size-11 place-items-center rounded-lg hover:bg-white/10 md:hidden"
        aria-expanded={menuOpen}
        aria-controls="main-menu"
        onclick={() => (menuOpen = !menuOpen)}
      >
        {#if menuOpen}<X aria-hidden="true" />{:else}<Menu aria-hidden="true" />{/if}
        <span class="sr-only">{menuOpen ? t('Close menu') : t('Open menu')}</span>
      </button>
    </div>
    <nav id="main-menu" aria-label={t('Main')} class={['px-3 pb-3 md:block', !menuOpen && 'hidden']}>
      <div class="mb-3 px-3 md:hidden"><LanguageSwitch compact /></div>
      {#if cityChoice}
        <label class="mb-3 flex items-center gap-2 px-3 text-sm text-white/85 md:hidden">
          <span>{t('City')}</span>
          {@render citySelect()}
        </label>
      {/if}
      <ul class="space-y-1">
        {#each links as { id, path, label, icon: Icon } (id)}
          <li>
            <a
              href="#{path}"
              aria-current={activeModule === id ? 'page' : undefined}
              class={[
                'flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm',
                activeModule === id ? 'bg-white/15 font-semibold' : 'text-white/85 hover:bg-white/10',
              ]}
              onclick={() => (menuOpen = false)}
            >
              <Icon size={18} aria-hidden="true" />
              {t(label)}
            </a>
          </li>
        {/each}
      </ul>
    </nav>
  </div>

  <div class="min-w-0">
    <header
      class="print:hidden flex flex-wrap items-center justify-between gap-3 border-b border-line bg-white px-4 py-1.5 md:px-8"
    >
      <div class="flex flex-wrap items-center gap-2">
        {#if user.environment === 'simulation'}
          <p class="rounded-full bg-warn-50 px-3 py-1 text-sm font-medium text-warn-700">{t('Simulated data')}</p>
        {/if}
        {#if cityChoice}
          <!-- On phones the city is chosen in the menu, so the top bar stays one row. -->
          <label class="flex items-center gap-2 text-sm text-muted max-md:hidden">
            <span>{t('City')}</span>
            {@render citySelect()}
          </label>
        {/if}
      </div>
      <div class="flex items-center gap-1">
        <!-- On phones the language is chosen in the menu, so the top bar stays one row. -->
        <div class="max-md:hidden"><LanguageSwitch compact /></div>
        <NotificationBell />
        <Popover>
          {#snippet button()}
            <CircleUserRound size={22} class="text-brand-700" aria-hidden="true" />
            <span class="sr-only">{t('Account menu for')}</span>
            <span class="max-w-40 truncate text-sm font-medium max-sm:sr-only">{user.name}</span>
            <ChevronDown size={16} aria-hidden="true" />
          {/snippet}
          {#snippet children(close)}
            <div class="border-b border-line px-3 pt-1 pb-3 text-sm">
              <p class="font-semibold break-words">{user.name}</p>
              <p class="text-muted">{user.role.name}</p>
            </div>
            <a href="#/account" class={item} onclick={close}><UserRound size={18} aria-hidden="true" />{t('My account')}</a>
            <button type="button" class={item} disabled={logout.busy} onclick={() => logout.run()}>
              <LogOut size={18} aria-hidden="true" />{t('Log out')}
            </button>
            {#if logout.error}<Notice tone="bad">{t('You are still logged in.')} {logout.error.message}</Notice>{/if}
          {/snippet}
        </Popover>
      </div>
    </header>

    <main bind:this={main} tabindex="-1" class={['px-4 py-6 outline-none md:px-8 md:py-8', quick.length > 0 && 'max-md:pb-28']}>
      <div class="mx-auto max-w-6xl">
        {#if user.portal === 'admin' && ['trips.manage', 'tracking.view_all'].some((key) => user.permissions.includes(key))}
          <UrgentBanner />
        {/if}
        {#if section}<ModuleTabs tabs={section.tabs} active={section.activeTab} label={section.module.label} />{/if}
        <!-- Office pages wait for the chosen city: rendered before it is known, they would load everything twice. -->
        {#if user.portal !== 'admin' || cityStore.loaded}
          {#key user.portal === 'admin' ? cityStore.current : ''}
            {@render children()}
          {/key}
        {/if}
      </div>
    </main>
  </div>
</div>

{#if quick.length > 0}
  <nav
    aria-label={t('Quick menu')}
    class="print:hidden fixed inset-x-0 bottom-0 z-[1100] border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
  >
    <ul class={['grid', quick.length === 4 ? 'grid-cols-4' : 'grid-cols-5']}>
      {#each quick as { path, label, short, icon: Icon } (path)}
        <li>
          <a
            href="#{path}"
            aria-current={isQuickCurrent(path) ? 'page' : undefined}
            class={[
              'flex min-h-16 flex-col items-center justify-center gap-1 text-xs',
              isQuickCurrent(path) ? 'font-semibold text-brand-700' : 'text-muted',
            ]}
            onclick={() => (menuOpen = false)}
          >
            <Icon size={22} aria-hidden="true" />
            {t(short ?? label)}
          </a>
        </li>
      {/each}
    </ul>
  </nav>
{/if}
