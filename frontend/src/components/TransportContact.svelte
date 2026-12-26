<script>
  import { t } from '../i18n/index.svelte.js';
  import Phone from '@lucide/svelte/icons/phone';
  import Mail from '@lucide/svelte/icons/mail';

  /**
   * How a family reaches the transport office of the school: its own number when the school gave one, otherwise
   * the school's. A driver's own number is never shown. "load" is the request for the person's schools.
   */
  let { load } = $props();
  let items = $state(null);
  let failed = $state(false);
  $effect(() => {
    let active = true;
    const refresh = () =>
      load()
        .then((answer) => {
          if (!active) return;
          items = answer.items;
          failed = false;
        })
        .catch(() => {
          if (active) failed = true;
        });
    refresh();
    window.addEventListener('online', refresh);
    return () => {
      active = false;
      window.removeEventListener('online', refresh);
    };
  });
</script>

{#if failed || (items && items.length > 0)}
  <section class="rounded-xl border border-line bg-white p-5" aria-label={t('Transport office')} data-testid="transport-contact">
    <h2 class="font-semibold">{t('Transport office')}</h2>
    {#if failed}
      <p class="mt-2 text-sm text-muted">{t('The contact details could not be loaded. Please contact the school.')}</p>
    {:else}
      <ul class="mt-2 space-y-3 text-sm">
        {#each items as office (office.schoolId)}
          {@const phone = office.transportPhone || office.phone}
          <li>
            {#if items.length > 1}<p class="font-medium">{office.school}</p>{/if}
            {#if phone}
              <a
                class="flex min-h-11 items-center gap-2 font-medium text-brand-700 underline"
                href={`tel:${phone.replace(/[^\d+]/g, '')}`}
              >
                <Phone size={16} aria-hidden="true" />
                {office.transportPhone ? t('Transport office') : t('School office')}: {phone}
              </a>
            {/if}
            {#if office.email}
              <a class="flex min-h-11 items-center gap-2 text-brand-700 underline" href={`mailto:${office.email}`}>
                <Mail size={16} aria-hidden="true" />
                {office.email}
              </a>
            {/if}
            {#if !phone && !office.email}
              <p class="text-muted">
                {t('{school} has not given a phone number or email yet. Please contact the school.', { school: office.school })}
              </p>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
  </section>
{/if}
