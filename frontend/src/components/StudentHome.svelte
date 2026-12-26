<script>
  import { t } from '../i18n/index.svelte.js';
  import BusFront from '@lucide/svelte/icons/bus-front';
  import CalendarClock from '@lucide/svelte/icons/calendar-clock';
  import History from '@lucide/svelte/icons/history';
  import { student } from '../stores/student.svelte.js';
  import { mainDirection } from '../utils/family.js';
  import Button from './Button.svelte';
  import Card from './Card.svelte';
  import ChildTrip from './ChildTrip.svelte';
  import Message from './Message.svelte';
  import Notice from './Notice.svelte';
  import Skeleton from './Skeleton.svelte';
  import TransportContact from './TransportContact.svelte';
  import { api } from '../services/api.js';

  $effect(() => student.use());

  const current = $derived(student.item);
  const main = $derived(current ? mainDirection(current.directions) : null);
  const other = $derived(current && main ? current.directions.find((entry) => entry.direction !== main.direction) : null);
  const primaryBus = $derived(main?.bus ?? other?.bus ?? null);
  const primaryRoute = $derived(main?.route ?? other?.route ?? null);
  const primaryStop = $derived(main?.stop ?? other?.stop ?? null);
</script>

{#if student.error && !current}
  <Message
    tone="bad"
    title={t('Your transport details cannot be shown')}
    text={student.error.message}
    action={{ label: 'Try again', run: student.reload }}
  />
{:else if !current}
  <div class="space-y-4" role="status">
    <span class="sr-only">{t('Loading')}</span>
    <Skeleton class="h-14 w-full" /><Skeleton class="h-48 w-full" />
  </div>
{:else}
  <div class="space-y-6">
    {#if student.connection !== 'connected'}
      <Notice tone="bad">{t('No live connection. What you see may be old. It is tried again by itself.')}</Notice>
    {/if}

    <Card title={t('Assigned bus and route')}>
      <div class="flex flex-wrap items-start justify-between gap-4">
        <div class="space-y-1 text-sm">
          <p class="text-base font-semibold">
            {current.name}
            <span class="ml-1 font-normal text-muted">({current.studentCode})</span>
          </p>
          <p class="text-muted">{t('Class {class}, section {section}', current)}</p>
          {#if primaryBus || primaryRoute}
            <p class="pt-1 font-medium">
              {primaryBus ? `${primaryBus.name} (${primaryBus.registrationNumber})` : t('No bus assigned yet')}
              {#if primaryRoute}
                · {primaryRoute.name} ({primaryRoute.code}){/if}
            </p>
            {#if primaryStop}<p class="text-muted">{t('Stop: {name}', primaryStop)}</p>{/if}
          {:else}
            <p class="pt-1 text-muted">{t('No bus seat assigned yet.')}</p>
          {/if}
        </div>
        <div class="flex flex-wrap gap-2">
          <Button kind="primary" icon={BusFront} href="#/my-bus">{t('Live tracking')}</Button>
          <Button icon={CalendarClock} href="#/my-schedule">{t('Schedule')}</Button>
          <Button icon={History} href="#/my-attendance">{t('Attendance')}</Button>
        </div>
      </div>
    </Card>

    <div class="grid items-start gap-4 lg:grid-cols-2">
      {#if main}
        <ChildTrip entry={main}>
          {#snippet action()}
            {#if main.leg?.tracking}
              <div class="mt-5">
                <Button kind="primary" href="#/my-bus">{t('Track live on map')}</Button>
              </div>
            {/if}
          {/snippet}
        </ChildTrip>
      {/if}
      {#if other}<ChildTrip entry={other} />{/if}
    </div>
    <TransportContact load={api.studentContacts} />
  </div>
{/if}
