<script>
  /** Tabs for the pages that belong to one module. Each tab keeps its own address and history entry. */
  let { tabs, active, label } = $props();
</script>

{#if tabs.length > 1}
  <nav aria-label="{label} tabs" class="print:hidden mb-6 overflow-x-auto">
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
            {tab.label}
          </a>
        </li>
      {/each}
    </ul>
  </nav>
{/if}
