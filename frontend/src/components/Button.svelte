<script>
  let { icon: Icon, children, ...rest } = $props();
</script>

<button
  type="button"
  class="inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-white px-4 text-sm font-medium text-brand-700 hover:bg-brand-50 disabled:opacity-60"
  {...rest}
>
  {#if Icon}<Icon size={16} aria-hidden="true" />{/if}
  {@render children()}
</button>
