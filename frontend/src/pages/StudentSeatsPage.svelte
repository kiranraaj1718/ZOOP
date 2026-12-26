<script>
  import { t } from '../i18n/index.svelte.js';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import CheckboxField from '../components/CheckboxField.svelte';
  import Dialog from '../components/Dialog.svelte';
  import Field from '../components/Field.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import SeatHistory from '../components/SeatHistory.svelte';
  import SeatSuggestions from '../components/SeatSuggestions.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createAction } from '../stores/action.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDate, todayIso } from '../utils/format.js';
  import { DIRECTION, SEAT_STATE, WAITING_STATE } from '../utils/labels.js';

  let { params } = $props();
  const { id } = $derived(params);
  const page = createResource(async () => {
    const [student, history] = await Promise.all([api.student(id), api.studentSeats(id)]);
    return { student, ...history };
  });
  $effect(() => {
    void id;
    chosen = {};
    searching = {};
    from = todayIso();
    to = '';
    separate = false;
    overrideReason = '';
    message = null;
    give.clear();
    page.reload();
  });
  const canAllocate = session.can('allocations.manage');

  // Choosing new seats. Both directions can be chosen first and are then given together.
  let searching = $state({});
  let chosen = $state({});
  let from = $state(todayIso());
  let to = $state('');
  let separate = $state(false);
  let overrideReason = $state('');
  let message = $state(null);
  const picks = $derived(Object.entries(chosen).filter(([, choice]) => choice));

  const openSeats = (seats, direction) =>
    seats.filter((seat) => seat.direction === direction && ['current', 'upcoming', 'suspended'].includes(seat.state));
  const openRequest = (requests, direction) =>
    requests.find((entry) => entry.direction === direction && entry.status === 'waiting');

  const give = createAction(async () => {
    const items = picks.map(([direction, { routeId, stopId }]) => ({
      ...{ studentId: id, direction, routeId },
      ...(stopId && { stopId }),
    }));
    const replace = picks.some(([direction]) => openSeats(page.data.seats, direction).length > 0);
    const { results } = await api.allocate({
      ...{ items, from, to: to || null, replace, mode: separate ? 'separate' : 'together', source: 'suggested' },
      ...(overrideReason && { overrideReason }),
    });
    const refused = results.filter((result) => !result.ok);
    message = {
      tone: refused.length > 0 ? 'info' : 'good',
      text: [
        `${results.length - refused.length} of ${results.length} seats were given.`,
        ...refused.map((result) => `${DIRECTION[result.direction].label}: ${result.message}`),
      ].join(' '),
    };
    chosen = {};
    searching = {};
    overrideReason = '';
    await page.reload();
  });
  const needsReason = $derived(give.error?.code === 'WAITING_FIRST' && session.can('routes.approve'));

  // Changes of one seat or request.
  let dialog = $state(null);
  let form = $state({});
  function open(name, record, fields) {
    form = { record, reason: '', from: todayIso(), to: '', expiresOn: '', ...fields };
    change.clear();
    message = null;
    dialog = name;
  }
  const WORK = {
    cancel: () => api.cancelSeat(form.record.id, { version: form.record.version, from: form.from, reason: form.reason }),
    break: () =>
      api.suspendSeat(form.record.id, {
        ...{ version: form.record.version, from: form.from, to: form.to, reason: form.reason },
      }),
    resume: () => api.resumeSeat(form.record.id, form.record.version),
    wait: () =>
      api.addWaiting({
        ...{ studentId: id, direction: form.direction, reason: form.reason, expiresOn: form.expiresOn || null },
      }),
  };
  const DONE = {
    cancel: 'The seat is cancelled.',
    break: 'The break is entered. The seat stays reserved.',
    resume: 'The break has ended.',
    wait: 'The student is on the waiting list.',
  };
  const change = createAction(async () => {
    await WORK[dialog]();
    message = { tone: 'good', text: DONE[dialog] };
    await page.reload();
  });
</script>

{#snippet seatCard(seat, direction)}
  <div class="mb-3 rounded-lg border border-line p-3 text-sm">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <a class="font-medium text-brand-700 underline" href="#/routes/{seat.route.id}">{seat.route.name}</a>
      <StatusBadge {...SEAT_STATE[seat.state]} />
    </div>
    <p class="mt-1 text-muted">
      {seat.endDate
        ? t('{stop}, from {from} to {to}', {
            stop: seat.stop.name,
            from: formatDate(seat.startDate),
            to: formatDate(seat.endDate),
          })
        : t('{stop}, from {from}', { stop: seat.stop.name, from: formatDate(seat.startDate) })}
    </p>
    {#if seat.suspension}
      <p class="mt-1">
        {t('Break from {from} to {to}: {reason}', {
          from: formatDate(seat.suspension.from),
          to: formatDate(seat.suspension.to),
          reason: seat.suspension.reason,
        })}
      </p>
    {/if}
    {#if canAllocate}
      <div class="mt-3 flex flex-wrap gap-2">
        <Button
          aria-label={t('Cancel seat in the {direction}', { direction })}
          onclick={() => open('cancel', seat, { from: seat.startDate > todayIso() ? seat.startDate : todayIso() })}
        >
          {t('Cancel seat')}
        </Button>
        {#if seat.suspension}
          <Button aria-label={t('End break in the {direction}', { direction })} onclick={() => open('resume', seat)}>
            {t('End break')}
          </Button>
        {:else}
          <Button aria-label={t('Enter break in the {direction}', { direction })} onclick={() => open('break', seat)}>
            {t('Enter break')}
          </Button>
        {/if}
      </div>
    {/if}
  </div>
{/snippet}

{#snippet confirm(name, title, confirmLabel, kind, content)}
  <Dialog
    bind:open={() => dialog === name, (value) => (dialog = value ? name : null)}
    {title}
    {confirmLabel}
    {kind}
    busy={change.busy}
    error={change.error}
    onconfirm={() => change.run()}
  >
    {@render content()}
  </Dialog>
{/snippet}

<Loadable resource={page} rows={6}>
  {#snippet children({ student, seats, requests })}
    <PageHeading
      title={student.name}
      text={t('{studentCode}, class {class} {section}', {
        studentCode: student.studentCode,
        class: student.class,
        section: student.section,
      })}
    >
      <div class="flex flex-wrap gap-3">
        <Button href="#/seats">{t('All students')}</Button>
        <Button href="#/students/{id}">{t('Student record')}</Button>
      </div>
    </PageHeading>

    <div class="space-y-5">
      {#if message}<Notice tone={message.tone}>{message.text}</Notice>{/if}

      <div class="grid items-start gap-5 lg:grid-cols-2">
        {#each ['morning', 'evening'] as direction (direction)}
          {@const own = openSeats(seats, direction)}
          {@const request = openRequest(requests, direction)}
          <Card title={DIRECTION[direction].long}>
            {#if !student[direction].enabled}
              <p class="text-sm text-muted">{t('This student does not use transport in the {direction}.', { direction })}</p>
            {:else}
              <p class="mb-3 text-sm">
                {t('Location:')} <span class="font-medium">{student[direction].stop?.name ?? 'not chosen yet'}</span>
              </p>
              {#each own as seat (seat.id)}{@render seatCard(seat, direction)}{/each}
              {#if request}
                <div class="mb-3 text-sm">
                  <StatusBadge {...WAITING_STATE.waiting} />
                  <p class="mt-1 text-muted">
                    {t('Since {requestedAt}: {reason}', { requestedAt: formatDate(request.requestedAt), reason: request.reason })}
                  </p>
                </div>
              {/if}
              {#if canAllocate && student[direction].stop}
                {#if chosen[direction]}<p class="mb-3 text-sm font-medium">
                    {t('Chosen: {label}', { label: chosen[direction].label })}
                  </p>{/if}
                {#if searching[direction]}
                  <SeatSuggestions
                    studentId={id}
                    {direction}
                    {from}
                    chosen={chosen[direction]}
                    onchoose={(choice) => {
                      give.clear();
                      chosen[direction] = choice;
                    }}
                  />
                {/if}
                <div class="mt-3 flex flex-wrap gap-3">
                  {#if !searching[direction]}
                    <Button
                      kind={own.length === 0 ? 'primary' : 'plain'}
                      aria-label={own.length > 0
                        ? t('Find another seat for the {direction}', { direction })
                        : t('Find a seat for the {direction}', { direction })}
                      onclick={() => (searching[direction] = true)}
                    >
                      {own.length > 0 ? 'Find another seat' : 'Find a seat'}
                    </Button>
                  {/if}
                  {#if own.length === 0 && !request}
                    <Button
                      aria-label={t('Waiting list for the {direction}', { direction })}
                      onclick={() => open('wait', null, { direction })}
                    >
                      {t('Waiting list')}
                    </Button>
                  {/if}
                </div>
              {/if}
            {/if}
          </Card>
        {/each}
      </div>

      {#if picks.length > 0}
        <Card title={picks.length === 1 ? t('Give this seat') : t('Give these seats')}>
          <form
            class="space-y-4"
            onsubmit={(event) => {
              event.preventDefault();
              give.run();
            }}
          >
            <ul class="list-disc pl-5 text-sm">
              {#each picks as [direction, choice] (direction)}<li>{DIRECTION[direction].label}: {choice.label}</li>{/each}
            </ul>
            <div class="grid gap-4 sm:grid-cols-2">
              <Field label={t('First day')} type="date" min={todayIso()} required bind:value={from} />
              <Field
                label={t('Last day (optional)')}
                type="date"
                min={from}
                hint={t('Empty: until further notice')}
                bind:value={to}
              />
            </div>
            {#if picks.length > 1}
              <CheckboxField
                label={t('Give each seat on its own')}
                hint={t('Without this, both seats are given or none.')}
                bind:checked={separate}
              />
            {/if}
            {#if needsReason || overrideReason}
              <Field
                label={t('Reason for passing over waiting students')}
                required
                maxlength="200"
                hint={t('Kept in the audit log')}
                bind:value={overrideReason}
              />
            {/if}
            {#if give.error}<Notice tone="bad">{give.error.message}</Notice>{/if}
            <div class="flex flex-wrap gap-3">
              <Button type="submit" kind="primary" busy={give.busy}>
                {picks.length === 1 ? t('Give seat') : t('Give both seats')}
              </Button>
              <Button onclick={() => (chosen = {})}>{t('Clear choice')}</Button>
            </div>
            {#if picks.some(([direction]) => openSeats(seats, direction).length > 0)}
              <p class="text-sm text-muted">{t('The present seat ends on the day before. It stays in the history.')}</p>
            {/if}
          </form>
        </Card>
      {/if}

      <Card title={t('History')}><SeatHistory {seats} {requests} /></Card>
    </div>

    {#snippet cancelForm()}
      <p>{t('The seat is free for others from this day on.')}</p>
      <Field label={t('First day without the seat')} type="date" min={todayIso()} required bind:value={form.from} />
      <Field label={t('Reason')} required maxlength="200" bind:value={form.reason} />
    {/snippet}
    {#snippet breakForm()}
      <p>{t('The student does not travel on these days. The seat stays reserved.')}</p>
      <div class="grid gap-4 sm:grid-cols-2">
        <Field label={t('First day')} type="date" min={todayIso()} required bind:value={form.from} />
        <Field label={t('Last day')} type="date" min={form.from} required bind:value={form.to} />
      </div>
      <Field label={t('Reason')} required maxlength="200" bind:value={form.reason} />
    {/snippet}
    {#snippet resumeText()}<p>{t('The student travels again from now on.')}</p>{/snippet}
    {#snippet waitForm()}
      <Field
        label={t('Reason')}
        required
        maxlength="200"
        hint={t('For example: no free seat on the bus')}
        bind:value={form.reason}
      />
      <Field label={t('Valid until (optional)')} type="date" min={todayIso()} bind:value={form.expiresOn} />
    {/snippet}
    {@render confirm('cancel', 'Cancel this seat?', 'Cancel seat', 'danger', cancelForm)}
    {@render confirm('break', 'Enter a break', 'Save break', 'primary', breakForm)}
    {@render confirm('resume', 'End the break?', 'End break', 'primary', resumeText)}
    {@render confirm('wait', `Put on the waiting list for the ${form.direction}`, 'Add to list', 'primary', waitForm)}
  {/snippet}
</Loadable>
