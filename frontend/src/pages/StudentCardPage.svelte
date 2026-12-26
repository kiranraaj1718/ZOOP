<script>
  import { t } from '../i18n/index.svelte.js';
  import qrcode from 'qrcode-generator';
  import Printer from '@lucide/svelte/icons/printer';
  import Button from '../components/Button.svelte';
  import Loadable from '../components/Loadable.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';

  /**
   * A student's transport card to print. The QR holds only a signed code with the student's ID; the driver scans
   * it to record boarding and getting off. The code is also printed as text for typing when a camera cannot read it.
   */
  let { params } = $props();
  const card = createResource(() => api.studentCard(params.id));
  $effect(() => {
    void params.id;
    card.reload();
  });
  const svgOf = (text) => {
    const qr = qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  };
</script>

<div class="print:hidden">
  <PageHeading
    title={t('Transport card')}
    text="Print this card for the student. The driver scans it when the student boards and gets off."
  />
</div>
<Loadable resource={card} rows={3}>
  {#snippet children(data)}
    <article
      class="mx-auto w-full max-w-sm rounded-xl border-2 border-brand-700 bg-white p-5 text-center print:border-black"
      aria-label={t('Transport card')}
    >
      <p class="text-xs tracking-wide text-muted uppercase">{data.school ?? 'School transport'}</p>
      <h2 class="mt-1 text-xl font-semibold">{data.name}</h2>
      <p class="text-sm text-muted">{data.class}</p>
      <!-- eslint-disable-next-line svelte/no-at-html-tags -- the SVG is made here from a code of the server, not from user text -->
      <div class="mx-auto my-4 w-56" role="img" aria-label={t('QR code of the card')}>{@html svgOf(data.code)}</div>
      <p class="font-mono text-xs break-all" data-testid="card-code">{data.code}</p>
      <p class="mt-2 text-xs text-muted">{t('Show this card to the driver when getting on and off the bus.')}</p>
    </article>
    <div class="mt-4 flex justify-center print:hidden">
      <Button icon={Printer} kind="primary" onclick={() => print()}>{t('Print')}</Button>
    </div>
  {/snippet}
</Loadable>
