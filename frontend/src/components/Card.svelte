<script>
  import { t } from '../i18n/index.svelte.js';
  let { title, action, children } = $props();
</script>

<section class="rounded-xl border border-line bg-white p-5">
  {#if title}
    <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 class="font-semibold">{t(title)}</h2>
      {@render action?.()}
    </div>
  {/if}
  {@render children()}
</section>
