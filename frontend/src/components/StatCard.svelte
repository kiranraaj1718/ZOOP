<script>
  import { t } from '../i18n/index.svelte.js';
  /** One figure, as an item of a list. With "href" the whole card leads to the records behind it. */
  let { label, value, detail, href } = $props();
</script>

<li>
  <svelte:element
    this={href ? 'a' : 'div'}
    {href}
    class={['block h-full rounded-xl border border-line bg-white p-5', href && 'hover:border-brand-600']}
  >
    <span class="text-sm text-muted">{t(label)}</span>
    <span class="mt-1 block text-3xl font-semibold">{value}</span>
    <span class="mt-1 block text-sm text-muted">{t(detail)}</span>
  </svelte:element>
</li>
