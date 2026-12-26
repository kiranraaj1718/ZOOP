<script>
  import { language, t } from '../i18n/index.svelte.js';
  import Button from './Button.svelte';
  import CheckboxField from './CheckboxField.svelte';
  import Field from './Field.svelte';
  import Notice from './Notice.svelte';
  import { api } from '../services/api.js';
  import { formatDate, todayIso } from '../utils/format.js';
  import { DIRECTION } from '../utils/labels.js';

  /**
   * "Not travelling" notices of one child: the parent tells the transport office ahead that the child will not
   * take the bus. A notice is no attendance: the driver still confirms it on the trip.
   */
  let { child, readOnly = false } = $props();
  let verified = $state(false);
  let sequence = 0;
  let items = $state(null);
  let daysAhead = $state(14);
  let failed = $state(null);
  let open = $state(false);
  let busy = $state('');
  let error = $state(null);
  let done = $state(null);
  const fresh = () => ({ date: todayIso(), morning: true, evening: true, reason: '' });
  let form = $state(fresh());

  // Noon, so that the step over a change of clock never lands on another day.
  const lastDay = $derived(new Date(Date.parse(`${todayIso()}T12:00:00`) + daysAhead * 86_400_000).toLocaleDateString('sv-SE'));
  const directions = $derived(['morning', 'evening'].filter((direction) => form[direction]));
  const both = (list) =>
    list.map((direction) => t(DIRECTION[direction].long).toLowerCase()).join(language.current === 'ta' ? ', ' : ' and ');

  async function load() {
    const id = ++sequence;
    try {
      const answer = await api.childAbsences(child.id);
      if (id !== sequence) return;
      verified = true;
      items = answer.items;
      daysAhead = answer.daysAhead;
      failed = null;
    } catch (reason) {
      if (id !== sequence) return;
      failed = reason.message;
    }
  }
  $effect(() => {
    void child.id;
    verified = false;
    if (!readOnly) load();
    else {
      sequence++;
      open = false;
    }
  });

  async function send(event) {
    event.preventDefault();
    if (readOnly || !verified || busy || directions.length === 0) return;
    busy = 'report';
    error = null;
    done = null;
    try {
      const body = { date: form.date, directions, ...(form.reason.trim() && { reason: form.reason.trim() }) };
      items = (await api.reportAbsence(child.id, body)).items;
      done = t('The transport office knows that {name} is not travelling on {date} ({which}).', {
        ...{ name: child.name, date: formatDate(form.date), which: both(directions) },
      });
      form = fresh();
      open = false;
    } catch (reason) {
      error = reason.message;
    } finally {
      busy = '';
    }
  }

  async function takeBack(notice, direction) {
    if (readOnly || !verified || busy) return;
    busy = `${notice.id}-${direction}`;
    error = null;
    done = null;
    try {
      items = (await api.cancelAbsence(child.id, notice.id, direction)).items;
      done = t('Taken back: {name} travels on {date} ({which}).', {
        ...{ name: child.name, date: formatDate(notice.date), which: both([direction]) },
      });
    } catch (reason) {
      error = reason.message;
    } finally {
      busy = '';
    }
  }
</script>

{#if !readOnly || items}
  <section class="rounded-xl border border-line bg-white p-5" aria-label={t('Not travelling: {name}', { name: child.name })}>
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="font-semibold">{t('Not travelling')}</h3>
      {#if !readOnly && verified && items && !open}
        <Button onclick={() => ((open = true), (done = null))}>{t('Tell the office')}</Button>
      {/if}
    </div>
    <p class="mt-1 text-sm text-muted">
      {t(
        'Tell the transport office ahead if {name} will not take the bus, up to {days} days ahead. Once the trip has started, please call the office instead.',
        { name: child.name, days: daysAhead },
      )}
    </p>
    {#if failed}
      <div class="mt-3"><Notice tone="bad">{t('The notices could not be loaded.')} {failed}</Notice></div>
    {:else if !items}
      <p class="mt-3 text-sm text-muted">{t('Loading…')}</p>
    {:else}
      {#if error}<div class="mt-3"><Notice tone="bad">{error}</Notice></div>{/if}
      {#if done}<div class="mt-3"><Notice tone="good">{done}</Notice></div>{/if}
      {#if open && !readOnly && verified}
        <form class="mt-4 grid gap-3 sm:grid-cols-2" onsubmit={send}>
          <Field label={t('Day')} type="date" required min={todayIso()} max={lastDay} bind:value={form.date} />
          <div class="grid gap-2">
            <CheckboxField label={DIRECTION.morning.long} bind:checked={form.morning} />
            <CheckboxField label={DIRECTION.evening.long} bind:checked={form.evening} />
          </div>
          <div class="sm:col-span-2">
            <Field label={t('Reason (optional, only the office sees it)')} maxlength="200" bind:value={form.reason} />
          </div>
          {#if directions.length === 0}
            <p class="text-sm font-medium text-bad-700 sm:col-span-2">{t('Choose the morning, the evening or both.')}</p>
          {/if}
          <div class="flex flex-wrap gap-2 sm:col-span-2">
            <Button kind="primary" type="submit" busy={busy === 'report'} disabled={directions.length === 0}>{t('Send')}</Button>
            <Button onclick={() => ((open = false), (error = null), (form = fresh()))}>{t('Cancel')}</Button>
          </div>
        </form>
      {/if}
      {#if items.length === 0}
        <p class="mt-3 text-sm text-muted">{t('No notice given.')}</p>
      {:else}
        <ul class="mt-3 divide-y divide-line text-sm" aria-label={t('Notices given for {name}', { name: child.name })}>
          {#each items as notice (notice.id)}
            <li class="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <p class="font-medium">{formatDate(notice.date)}: {both(notice.directions)}</p>
                {#if notice.reason}<p class="text-muted">{notice.reason}</p>{/if}
              </div>
              <div class="flex flex-wrap gap-2">
                {#each !readOnly && verified ? notice.directions : [] as direction (direction)}
                  <Button
                    aria-label={t('Take back {which} notice of {date}', {
                      which: t(DIRECTION[direction].label).toLowerCase(),
                      date: formatDate(notice.date),
                    })}
                    busy={busy === `${notice.id}-${direction}`}
                    onclick={() => takeBack(notice, direction)}
                  >
                    {t('Take back {which}', { which: t(DIRECTION[direction].label).toLowerCase() })}
                  </Button>
                {/each}
              </div>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
  </section>
{/if}
