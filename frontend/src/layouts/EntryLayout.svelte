<script>
  import BusFront from '@lucide/svelte/icons/bus-front';

  /** Frame for the pages that are shown before login. */
  let { title, children } = $props();
</script>

<svelte:head><title>{title} · School Transport</title></svelte:head>

<main class="grid min-h-screen place-items-center px-4 py-10">
  <div class="w-full max-w-md">
    <p class="mb-6 flex items-center justify-center gap-2.5 text-lg font-semibold text-brand-900">
      <BusFront size={26} aria-hidden="true" />School Transport
    </p>
    <div class="rounded-xl border border-line bg-white p-6 sm:p-8">
      <h1 class="mb-5 text-xl font-semibold">{title}</h1>
      {@render children()}
    </div>
  </div>
</main>
