<script>
  import CircleCheck from '@lucide/svelte/icons/circle-check';
  import CircleX from '@lucide/svelte/icons/circle-x';
  import Info from '@lucide/svelte/icons/info';

  /** One line inside a form or page. Errors are read out at once by screen readers. */
  let { tone = 'info', children } = $props();
  const tones = {
    info: { icon: Info, style: 'bg-brand-50 text-brand-900' },
    good: { icon: CircleCheck, style: 'bg-good-50 text-good-700' },
    bad: { icon: CircleX, style: 'bg-bad-50 text-bad-700' },
  };
  const { icon: Icon, style } = $derived(tones[tone]);
</script>

<div role={tone === 'bad' ? 'alert' : 'status'} class={['flex items-start gap-2.5 rounded-lg px-4 py-3 text-sm', style]}>
  <Icon size={18} class="mt-px shrink-0" aria-hidden="true" />
  <div class="min-w-0">{@render children()}</div>
</div>
