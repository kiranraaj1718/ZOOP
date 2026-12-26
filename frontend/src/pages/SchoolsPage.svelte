<script>
  import { t } from '../i18n/index.svelte.js';
  import Plus from '@lucide/svelte/icons/plus';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Message from '../components/Message.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDate, todayIso } from '../utils/format.js';
  import { DAY_NAMES, SCHOOL_STATUS } from '../utils/labels.js';

  const schools = createResource(async () => {
    const { items } = await api.schools();
    return Promise.all(items.map((school) => api.school(school.id)));
  });
  $effect(() => {
    schools.reload();
  });

  const nextHoliday = (school) => school.holidays.find((holiday) => holiday.date >= todayIso());
</script>

<PageHeading title={t('Schools')} text="Schools, their timings, classes and sections.">
  {#if session.can('settings.manage')}
    <Button kind="primary" icon={Plus} href="#/schools/new">{t('Add school')}</Button>
  {/if}
</PageHeading>

<Loadable resource={schools} rows={3}>
  {#snippet children(items)}
    {#if items.length === 0}
      <Message title={t('No school registered')} text="Add the school before buses, stops and students are created." />
    {:else}
      <ul class="grid gap-5 lg:grid-cols-2">
        {#each items as school (school.id)}
          <li>
            <Card title={school.name}>
              {#snippet action()}
                <div class="flex items-center gap-2">
                  <StatusBadge {...SCHOOL_STATUS[school.status]} />
                  {#if session.can('settings.manage')}
                    <Button href="#/schools/{school.id}" aria-label={t('Edit {school}', { school: school.name })}>
                      {t('Edit')}
                    </Button>
                  {/if}
                </div>
              {/snippet}
              <dl class="grid gap-3 text-sm sm:grid-cols-2 [&_dd]:font-medium [&_dt]:text-muted">
                <div>
                  <dt>{t('Code')}</dt>
                  <dd>{school.code}</dd>
                </div>
                <div>
                  <dt>{t('City')}</dt>
                  <dd class="capitalize">{school.city}</dd>
                </div>
                <div class="sm:col-span-2">
                  <dt>{t('Address')}</dt>
                  <dd class="font-normal">{school.address}</dd>
                </div>
                <div>
                  <dt>{t('Phone')}</dt>
                  <dd>{school.phone || 'Not given'}</dd>
                </div>
                <div>
                  <dt>{t('Email')}</dt>
                  <dd>{school.email || 'Not given'}</dd>
                </div>
                <div>
                  <dt>{t('Opening hours')}</dt>
                  <dd>
                    {t('{openingTime} to {closingTime}', { openingTime: school.openingTime, closingTime: school.closingTime })}
                  </dd>
                </div>
                <div>
                  <dt>{t('Buses arrive / leave')}</dt>
                  <dd>{school.morningArrival} / {school.eveningDeparture}</dd>
                </div>
                <div>
                  <dt>{t('Operating days')}</dt>
                  <dd>{school.operatingDays.map((day) => DAY_NAMES[day]).join(', ')}</dd>
                </div>
                <div>
                  <dt>{t('Next holiday')}</dt>
                  <dd>
                    {nextHoliday(school)
                      ? `${nextHoliday(school).name}, ${formatDate(nextHoliday(school).date)}`
                      : 'None entered'}
                  </dd>
                </div>
                <div>
                  <dt>{t('Time zone')}</dt>
                  <dd>{school.timeZone}</dd>
                </div>
                <div>
                  <dt>{t('Classes')}</dt>
                  <dd>{school.classes.join(', ')}</dd>
                </div>
                <div>
                  <dt>{t('Sections')}</dt>
                  <dd>{school.sections.join(', ')}</dd>
                </div>
              </dl>
              <div class="mt-4 flex flex-wrap gap-3 border-t border-line pt-3 text-sm">
                <a class="font-medium text-brand-700 underline" href="#/students?schoolId={school.id}">
                  {t('{students} students', { students: school.resources.students })}
                </a>
                <a class="font-medium text-brand-700 underline" href="#/stops">
                  {t('{stops} stops', { stops: school.resources.stops })}
                </a>
                <a class="font-medium text-brand-700 underline" href="#/buses?schoolId={school.id}">
                  {t('{buses} buses', { buses: school.resources.buses })}
                </a>
              </div>
            </Card>
          </li>
        {/each}
      </ul>
    {/if}
  {/snippet}
</Loadable>
