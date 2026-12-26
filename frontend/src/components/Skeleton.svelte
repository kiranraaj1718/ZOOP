<script>
  /** Grey placeholder shown while content loads. */
  let { class: size = 'h-4 w-full' } = $props();
</script>

<span class={['block animate-pulse rounded bg-line', size]} aria-hidden="true"></span>
