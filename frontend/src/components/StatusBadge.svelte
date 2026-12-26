<script>
  import { t } from '../i18n/index.svelte.js';
  import CircleCheck from '@lucide/svelte/icons/circle-check';
  import CircleMinus from '@lucide/svelte/icons/circle-minus';
  import CircleX from '@lucide/svelte/icons/circle-x';
  import TriangleAlert from '@lucide/svelte/icons/triangle-alert';

  /** The icon and the words carry the meaning; colour only supports them. */
  let { tone, label } = $props();

  const tones = {
    neutral: { icon: CircleMinus, style: 'bg-canvas text-muted' },
    good: { icon: CircleCheck, style: 'bg-good-50 text-good-700' },
    warn: { icon: TriangleAlert, style: 'bg-warn-50 text-warn-700' },
    bad: { icon: CircleX, style: 'bg-bad-50 text-bad-700' },
  };
  const { icon: Icon, style } = $derived(tones[tone]);
</script>

<span class={['inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium whitespace-nowrap', style]}>
  <Icon size={15} aria-hidden="true" />
  {t(label)}
</span>
