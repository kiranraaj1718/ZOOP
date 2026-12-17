<script>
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

<PageHeading title="Schools" text="Schools, their timings, classes and sections.">
  {#if session.can('settings.manage')}
    <Button kind="primary" icon={Plus} href="#/schools/new">Add school</Button>
  {/if}
</PageHeading>

<Loadable resource={schools} rows={3}>
  {#snippet children(items)}
    {#if items.length === 0}
      <Message title="No school registered" text="Add the school before buses, stops and students are created." />
    {:else}
      <ul class="grid gap-5 lg:grid-cols-2">
        {#each items as school (school.id)}
          <li>
            <Card title={school.name}>
              {#snippet action()}
                <div class="flex items-center gap-2">
                  <StatusBadge {...SCHOOL_STATUS[school.status]} />
                  {#if session.can('settings.manage')}
                    <Button href="#/schools/{school.id}" aria-label="Edit {school.name}">Edit</Button>
                  {/if}
                </div>
              {/snippet}
              <dl class="grid gap-3 text-sm sm:grid-cols-2 [&_dd]:font-medium [&_dt]:text-muted">
                <div>
                  <dt>Code</dt>
                  <dd>{school.code}</dd>
                </div>
                <div>
                  <dt>City</dt>
                  <dd class="capitalize">{school.city}</dd>
                </div>
                <div class="sm:col-span-2">
                  <dt>Address</dt>
                  <dd class="font-normal">{school.address}</dd>
                </div>
                <div>
                  <dt>Phone</dt>
                  <dd>{school.phone || 'Not given'}</dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>{school.email || 'Not given'}</dd>
                </div>
                <div>
                  <dt>Opening hours</dt>
                  <dd>{school.openingTime} to {school.closingTime}</dd>
                </div>
                <div>
                  <dt>Buses arrive / leave</dt>
                  <dd>{school.morningArrival} / {school.eveningDeparture}</dd>
                </div>
                <div>
                  <dt>Operating days</dt>
                  <dd>{school.operatingDays.map((day) => DAY_NAMES[day]).join(', ')}</dd>
                </div>
                <div>
                  <dt>Next holiday</dt>
                  <dd>
                    {nextHoliday(school)
                      ? `${nextHoliday(school).name}, ${formatDate(nextHoliday(school).date)}`
                      : 'None entered'}
                  </dd>
                </div>
                <div>
                  <dt>Time zone</dt>
                  <dd>{school.timeZone}</dd>
                </div>
                <div>
                  <dt>Classes</dt>
                  <dd>{school.classes.join(', ')}</dd>
                </div>
                <div>
                  <dt>Sections</dt>
                  <dd>{school.sections.join(', ')}</dd>
                </div>
              </dl>
              <div class="mt-4 flex flex-wrap gap-3 border-t border-line pt-3 text-sm">
                <a class="font-medium text-brand-700 underline" href="#/students?schoolId={school.id}">
                  {school.resources.students} students
                </a>
                <a class="font-medium text-brand-700 underline" href="#/stops">{school.resources.stops} stops</a>
                <a class="font-medium text-brand-700 underline" href="#/buses?schoolId={school.id}">
                  {school.resources.buses} buses
                </a>
              </div>
            </Card>
          </li>
        {/each}
      </ul>
    {/if}
  {/snippet}
</Loadable>
