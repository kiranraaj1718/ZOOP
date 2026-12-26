<script>
  /** size="large": the driver screens (add-tamil-and-driver-mode 3.1), at least 56 px high with 18 px text. */
  let { icon: Icon, kind = 'plain', size = 'normal', busy = false, href, children, ...rest } = $props();

  const kinds = {
    plain: 'border-line bg-white text-brand-700 hover:bg-brand-50',
    primary: 'border-brand-700 bg-brand-700 text-white hover:bg-brand-900',
    danger: 'border-bad-700 bg-bad-700 text-white hover:opacity-90',
  };
  const style = $derived([
    'inline-flex items-center justify-center gap-2 rounded-lg border font-medium disabled:opacity-60',
    size === 'large' ? 'min-h-14 px-5 text-lg' : 'min-h-11 px-4 text-sm',
    kinds[kind],
  ]);
  const iconSize = $derived(size === 'large' ? 22 : 16);
</script>

{#if href}
  <a {href} class={style} {...rest}>
    {#if Icon}<Icon size={iconSize} aria-hidden="true" />{/if}
    {@render children()}
  </a>
{:else}
  <button type="button" class={style} {...rest} disabled={busy || rest.disabled}>
    {#if Icon}<Icon size={iconSize} aria-hidden="true" />{/if}
    {@render children()}
  </button>
{/if}
