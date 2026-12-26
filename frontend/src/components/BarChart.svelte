<script>
  import { t } from '../i18n/index.svelte.js';
  import { BarController, BarElement, CategoryScale, Chart, Legend, LinearScale, Tooltip } from 'chart.js';

  Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip, Legend);

  /**
   * Bars with a tooltip, and a table with the same numbers. Several series are stacked when they are parts
   * of one whole, and side by side with stacked={false} when they are compared. series: [{ label, data }].
   */
  let { title, rowTitle, labels, series, horizontal = false, stacked = true } = $props();

  // Checked for colour blindness and for contrast on white.
  const COLORS = ['#16699b', '#d97a1f'];
  let canvas = $state();

  $effect(() => {
    const style = getComputedStyle(document.documentElement);
    const [ink, line] = ['--color-muted', '--color-line'].map((name) => style.getPropertyValue(name));
    const values = {
      stacked,
      beginAtZero: true,
      grid: { color: line },
      ticks: { precision: 0, color: ink },
      border: { display: false },
    };
    const names = { stacked, grid: { display: false }, ticks: { color: ink, autoSkip: false } };
    const chart = new Chart(canvas, {
      type: 'bar',
      data: {
        labels: [...labels],
        datasets: series.map(({ label, data }, index) => ({
          ...{ label, data: [...data], backgroundColor: COLORS[index], maxBarThickness: 26 },
          // A thin white edge separates the parts of a stack.
          ...{
            borderColor: '#fff',
            borderWidth: stacked && series.length > 1 ? 1 : 0,
            borderRadius: !stacked || index === series.length - 1 ? 4 : 0,
          },
        })),
      },
      options: {
        ...{ responsive: true, maintainAspectRatio: false, animation: false, indexAxis: horizontal ? 'y' : 'x' },
        interaction: { mode: 'index', axis: horizontal ? 'y' : 'x', intersect: false },
        plugins: {
          legend: { display: series.length > 1, position: 'bottom', labels: { color: ink, boxWidth: 12, boxHeight: 12 } },
        },
        scales: horizontal ? { x: values, y: names } : { x: names, y: values },
      },
    });
    return () => chart.destroy();
  });
</script>

<figure>
  <!-- A horizontal chart grows with its rows, so every name stays readable however many there are. -->
  <div class="relative w-full" style:height="{horizontal ? Math.max(240, labels.length * 22 + 48) : 240}px">
    <canvas bind:this={canvas} aria-label={t('{title}. The table below has the same numbers.', { title })}></canvas>
  </div>
  <details class="mt-3 text-sm">
    <summary class="cursor-pointer font-medium text-brand-700">{t('Show as a table')}</summary>
    <table class="mt-2 w-full text-left">
      <caption class="sr-only">{t(title)}</caption>
      <thead>
        <tr class="border-b border-line">
          <th scope="col" class="py-2 font-medium">{rowTitle}</th>
          {#each series as { label } (label)}<th scope="col" class="py-2 text-right font-medium">{t(label)}</th>{/each}
        </tr>
      </thead>
      <tbody class="divide-y divide-line">
        {#each labels as label, index (index)}
          <tr>
            <th scope="row" class="py-1.5 font-normal">{label}</th>
            {#each series as item (item.label)}<td class="py-1.5 text-right tabular-nums">{item.data[index]}</td>{/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </details>
</figure>
