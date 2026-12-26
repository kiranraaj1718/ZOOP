<script>
  import { t } from '../i18n/index.svelte.js';
  /** Tabs for the pages that belong to one module. Each tab keeps its own address and history entry. */
  let { tabs, active, label } = $props();

  // On a narrow screen the strip scrolls sideways; a fading edge with "More" shows that tabs follow.
  let strip = $state();
  let more = $state(false);
  const measure = () => {
    if (strip) more = strip.scrollLeft + strip.clientWidth < strip.scrollWidth - 2;
  };
  $effect(() => {
    if (!strip) return;
    // The open tab is always in view, even when it is the last one.
    strip.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    return () => observer.disconnect();
  });
</script>

{#if tabs.length > 1}
  <nav aria-label={t('{label} tabs', { label })} class="print:hidden relative mb-6">
    <div bind:this={strip} class="overflow-x-auto" onscroll={measure}>
      <ul class="flex min-w-max gap-1 border-b border-line">
        {#each tabs as tab (tab.path)}
          <li>
            <a
              href="#{tab.path}"
              aria-current={tab.path === active ? 'page' : undefined}
              class={[
                'inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium whitespace-nowrap',
                tab.path === active
                  ? 'border-brand-700 text-brand-700'
                  : 'border-transparent text-muted hover:border-line hover:text-ink',
              ]}
            >
              {t(tab.label)}
            </a>
          </li>
        {/each}
      </ul>
    </div>
    {#if more}
      <span
        class="pointer-events-none absolute inset-y-0 right-0 flex items-center bg-linear-to-l from-canvas via-canvas to-transparent pr-1 pl-8 text-xs font-medium text-muted"
        aria-hidden="true"
        data-testid="more-tabs"
      >
        {t('More ›')}
      </span>
    {/if}
  </nav>
{/if}
