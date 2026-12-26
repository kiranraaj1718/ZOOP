<script>
  import { t } from '../i18n/index.svelte.js';
  import { formatDateTime } from '../utils/format.js';

  /**
   * A small trend line for a stat tile (monitoring page). One series, so no legend: the tile's label names it.
   * The line breaks where no value was measured; nothing is drawn across a gap. The optional limit is a dashed line,
   * and the tile prints its name and number. Pointer and keyboard focus show a point's time and value; every value
   * is also in the page's table view.
   */
  let { points = [], limit = null, label, format = (value) => String(value) } = $props();
  const W = 120;
  const H = 32;
  const PAD = 3;

  const measured = (value) => value !== null && value !== undefined && Number.isFinite(value);
  const values = $derived(points.map((point) => point.value).filter(measured));
  const top = $derived(Math.max(0, ...values, measured(limit) ? limit : 0) || 1);
  const x = (index) => (points.length <= 1 ? W - PAD : PAD + (index / (points.length - 1)) * (W - 2 * PAD));
  const y = (value) => H - PAD - (value / top) * (H - 2 * PAD);
  const segments = $derived.by(() => {
    const result = [];
    let current = [];
    points.forEach((point, index) => {
      if (!measured(point.value)) {
        if (current.length) result.push(current);
        current = [];
      } else current.push([x(index), y(point.value)]);
    });
    if (current.length) result.push(current);
    return result;
  });
  const last = $derived(points.findLastIndex((point) => measured(point.value)));
  let shown = $state(null);

  function follow(event) {
    const box = event.currentTarget.getBoundingClientRect();
    const share = ((event.clientX - box.left) / box.width) * W;
    const index = Math.round(((share - PAD) / (W - 2 * PAD)) * (points.length - 1));
    shown = Math.max(0, Math.min(points.length - 1, index));
  }
  function step(event) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const from = shown ?? last;
    shown = Math.max(0, Math.min(points.length - 1, from + (event.key === 'ArrowLeft' ? -1 : 1)));
  }
</script>

{#if values.length}
  <div class="relative mt-2">
    <svg
      viewBox="0 0 {W} {H}"
      preserveAspectRatio="none"
      class="h-8 w-full cursor-crosshair overflow-visible"
      role="img"
      aria-label={label}
      tabindex="0"
      onpointermove={follow}
      onpointerleave={() => (shown = null)}
      onfocus={() => (shown = last)}
      onblur={() => (shown = null)}
      onkeydown={step}
    >
      {#if measured(limit)}
        <line
          x1="0"
          x2={W}
          y1={y(limit)}
          y2={y(limit)}
          stroke="var(--color-muted)"
          stroke-width="1.5"
          stroke-dasharray="6 4"
          vector-effect="non-scaling-stroke"
        />
      {/if}
      {#if shown !== null}
        <line
          x1={x(shown)}
          x2={x(shown)}
          y1="0"
          y2={H}
          stroke="var(--color-line)"
          stroke-width="1"
          vector-effect="non-scaling-stroke"
        />
      {/if}
      {#each segments as segment, index (index)}
        {#if segment.length > 1}
          <polyline
            points={segment.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ')}
            fill="none"
            stroke="var(--color-brand-600)"
            stroke-width="2"
            stroke-linejoin="round"
            stroke-linecap="round"
            vector-effect="non-scaling-stroke"
          />
        {/if}
      {/each}
    </svg>
    <!-- Points as HTML, so they stay round although the line stretches with the tile. -->
    {#each segments.filter((segment) => segment.length === 1) as [[px, py]], index (index)}
      <span
        class="pointer-events-none absolute size-1.5 -translate-1/2 rounded-full bg-brand-600"
        style="left: {(px / W) * 100}%; top: {(py / H) * 100}%"
      ></span>
    {/each}
    {#if last >= 0}
      <span
        class="pointer-events-none absolute size-2 -translate-1/2 rounded-full bg-brand-700 ring-2 ring-white"
        style="left: {(x(last) / W) * 100}%; top: {(y(points[last].value) / H) * 100}%"
      ></span>
    {/if}
    {#if shown !== null}
      {@const point = points[shown]}
      <div
        class="pointer-events-none absolute bottom-full z-10 mb-1 -translate-x-1/2 rounded border border-line bg-white px-2 py-1 text-xs whitespace-nowrap shadow-sm"
        style="left: {Math.min(85, Math.max(15, (x(shown) / W) * 100))}%"
        role="status"
      >
        <span class="text-muted">{formatDateTime(point.at)}</span>
        <span class="ml-1 font-medium">{measured(point.value) ? format(point.value) : t('Not measured')}</span>
      </div>
    {/if}
  </div>
{:else}
  <p class="mt-2 text-xs text-muted">{t('No trend yet')}</p>
{/if}
