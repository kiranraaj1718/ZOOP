<script>
  import { t } from '../i18n/index.svelte.js';
  import Phone from '@lucide/svelte/icons/phone';
  import { api } from '../services/api.js';

  /**
   * Who to call in an emergency: the public numbers and the transport office of the driver's schools, with the
   * school's own steps. A copy is kept on the phone so it still shows without a connection.
   */
  let { onoffice } = $props();
  const CACHE = 'bell-emergency';
  const FALLBACK = {
    numbers: [
      { label: 'Emergency', number: '112' },
      { label: 'Ambulance', number: '108' },
      { label: 'Police', number: '100' },
    ],
    schools: [],
  };
  const cached = () => {
    try {
      return JSON.parse(localStorage.getItem(CACHE) ?? 'null');
    } catch {
      return null;
    }
  };
  let data = $state(cached() ?? FALLBACK);
  let fromCache = $state(true);
  $effect(() => {
    api
      .driverEmergency()
      .then((answer) => {
        data = answer;
        fromCache = false;
        try {
          localStorage.setItem(CACHE, JSON.stringify({ numbers: answer.numbers, schools: answer.schools }));
        } catch {
          // A full or blocked storage only means no offline copy.
        }
      })
      .catch(() => {});
  });
  $effect(() => onoffice?.(data.schools.find((school) => school.officePhone)?.officePhone ?? ''));
</script>

<details class="rounded-xl border border-line bg-white p-4">
  <summary class="flex min-h-11 cursor-pointer items-center gap-2 font-semibold">
    <Phone size={18} aria-hidden="true" />{t('Emergency numbers')}
  </summary>
  <div class="mt-3 space-y-4">
    <ul class="grid gap-2 sm:grid-cols-3">
      {#each data.numbers as item (item.number)}
        <li>
          <a href="tel:{item.number}" class="flex min-h-14 flex-col items-center justify-center rounded-lg border border-line">
            <span class="text-lg font-semibold">{item.number}</span>
            <span class="text-sm text-muted">{t(item.label)}</span>
          </a>
        </li>
      {/each}
    </ul>
    {#each data.schools as school (school.schoolId)}
      <div>
        <p class="font-semibold">{school.name}</p>
        {#if school.officePhone}
          <a
            href="tel:{school.officePhone}"
            class="mt-1 inline-flex min-h-11 items-center gap-2 font-medium text-brand-700 underline"
          >
            {t('Transport office: {phone}', { phone: school.officePhone })}
          </a>
        {:else}
          <p class="text-sm text-muted">{t('No transport office number is set. Ask the office to add it.')}</p>
        {/if}
        {#if school.steps}<p class="mt-2 text-sm whitespace-pre-line">{school.steps}</p>{/if}
      </div>
    {/each}
    {#if fromCache}<p class="text-sm text-muted">{t('Shown from this phone; it may be out of date.')}</p>{/if}
  </div>
</details>
