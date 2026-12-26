<script>
  /** A button that opens a small panel. "label" is needed when the button shows only an icon. It closes with Escape, with a click elsewhere, after a choice, or when the page changes. */
  let { label, button, children } = $props();

  const id = $props.id();
  let open = $state(false);
  let box = $state();
  let trigger = $state();
  const close = () => (open = false);

  function onkeydown(event) {
    if (event.key !== 'Escape' || !open) return;
    close();
    trigger.focus();
  }
</script>

<svelte:window {onkeydown} onhashchange={close} onpointerdown={(event) => open && !box.contains(event.target) && close()} />

<div
  bind:this={box}
  class="relative"
  onfocusout={(event) => event.relatedTarget && !box.contains(event.relatedTarget) && close()}
>
  <button
    bind:this={trigger}
    type="button"
    class="flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg px-2 hover:bg-brand-50"
    aria-label={label}
    aria-expanded={open}
    aria-controls={open ? id : undefined}
    onclick={() => (open = !open)}
  >
    {@render button()}
  </button>
  {#if open}
    <div {id} class="absolute right-0 z-[1500] mt-1 w-64 rounded-xl border border-line bg-white p-2 shadow-lg">
      {@render children(close)}
    </div>
  {/if}
</div>
