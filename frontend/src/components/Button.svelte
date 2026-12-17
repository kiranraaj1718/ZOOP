<script>
  let { icon: Icon, kind = 'plain', busy = false, href, children, ...rest } = $props();

  const kinds = {
    plain: 'border-line bg-white text-brand-700 hover:bg-brand-50',
    primary: 'border-brand-700 bg-brand-700 text-white hover:bg-brand-900',
    danger: 'border-bad-700 bg-bad-700 text-white hover:opacity-90',
  };
  const style = $derived([
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-4 text-sm font-medium disabled:opacity-60',
    kinds[kind],
  ]);
</script>

{#if href}
  <a {href} class={style} {...rest}>
    {#if Icon}<Icon size={16} aria-hidden="true" />{/if}
    {@render children()}
  </a>
{:else}
  <button type="button" class={style} {...rest} disabled={busy || rest.disabled}>
    {#if Icon}<Icon size={16} aria-hidden="true" />{/if}
    {@render children()}
  </button>
{/if}
