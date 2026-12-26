<script>
  import { t } from '../i18n/index.svelte.js';
  import BarChart from '../components/BarChart.svelte';
  import Button from '../components/Button.svelte';
  import Card from '../components/Card.svelte';
  import Loadable from '../components/Loadable.svelte';
  import Message from '../components/Message.svelte';
  import Notice from '../components/Notice.svelte';
  import PageHeading from '../components/PageHeading.svelte';
  import StatCard from '../components/StatCard.svelte';
  import StatusBadge from '../components/StatusBadge.svelte';
  import { api } from '../services/api.js';
  import { cityStore } from '../stores/city.svelte.js';
  import { createResource } from '../stores/resource.svelte.js';
  import { session } from '../stores/session.svelte.js';
  import { formatDateTime } from '../utils/format.js';

  /**
   * Arrival time estimates: the shared baseline against each trained model, on the held-out test days and on the
   * estimates made live. All figures come from the measurements; nothing is filled in.
   */
  const performance = createResource(api.aiPerformance);
  $effect(() => {
    performance.reload();
  });
  let busy = $state('');
  let failure = $state(null);
  const seconds = (value) => (value === null || value === undefined ? '–' : `${Math.round(value)} s`);
  const share = (value) => (value === null || value === undefined ? '–' : `${value.toFixed(1)} %`);

  const training = createResource(api.training);
  $effect(() => {
    if (session.can('settings.manage')) training.reload();
  });
  $effect(() => {
    if (training.data?.state !== 'running') return;
    const timer = setInterval(async () => {
      await training.reload();
      if (training.data?.state === 'completed') await performance.reload();
    }, 5000);
    return () => clearInterval(timer);
  });
  async function train() {
    busy = 'training';
    failure = null;
    try {
      await api.startTraining();
      await training.reload();
    } catch (error) {
      failure = error.message;
    } finally {
      busy = '';
    }
  }

  async function change(model, on) {
    busy = model.version;
    failure = null;
    try {
      await (on ? api.activateModel(model.version) : api.deactivateModel(model.version));
      await performance.reload();
    } catch (error) {
      failure = error.message;
    } finally {
      busy = '';
    }
  }
</script>

<PageHeading
  title={t('AI performance')}
  text="How close the arrival estimates are: the shared timetable rule (baseline) against the trained LightGBM model. Trained and tested on simulated trips only."
/>
{#if cityStore.current && cityStore.defaultCity && cityStore.current !== cityStore.defaultCity}
  <div class="mb-4">
    <Notice>
      {t('The live AI arrival-time model is trained on {trainedOn} simulation data only and has not been validated for {city}.', {
        trainedOn: cityStore.defaultCity === 'chennai' ? 'Chennai' : 'Coimbatore',
        city: cityStore.active?.name ?? cityStore.current,
      })}
    </Notice>
  </div>
{/if}

{#if failure}<div class="mb-4"><Message tone="bad" title={t('Not changed')} text={failure} /></div>{/if}

{#if session.can('settings.manage')}
  <div class="mb-6">
    <Card title={t('Retrain the ETA model')}>
      <p class="mb-3 text-sm">
        {t('Train a candidate on the registered {city} simulation dataset. Review its test results below before activation.', {
          city: cityStore.defaultCity === 'chennai' ? 'Chennai' : 'Coimbatore',
        })}
      </p>
      {#if training.data?.offered === false}
        <p class="text-sm text-muted">
          {t('Models are trained on the development computer and shipped with a release. This server does not retrain them.')}
        </p>
      {:else}
        <Button onclick={train} disabled={Boolean(busy) || training.data?.state === 'running'}>{t('Train candidate')}</Button>
      {/if}
      <p class="mt-2 text-sm" aria-live="polite">
        {training.error?.message ?? (training.data ? 'Training status: ' + training.data.state : '')}
      </p>
    </Card>
  </div>
{/if}
<Loadable resource={performance} rows={5}>
  {#snippet children({ models, live })}
    <div class="space-y-6 wrap-anywhere">
      {#each models as model (model.version)}
        {@const test = model.test}
        <Card title={`Model ${model.version}`}>
          {#snippet action()}
            {#if model.status === 'active'}<StatusBadge tone="good" label={t('In use for live estimates')} />
            {:else if model.offered === false}<StatusBadge tone="neutral" label={t('Experiment, not usable here')} />
            {:else if model.criterionMet}<StatusBadge tone="neutral" label={t('Not in use')} />
            {:else}<StatusBadge tone="warn" label={t('Not better than the baseline')} />{/if}
          {/snippet}
          {#if model.offered === false}
            <p class="text-sm text-muted">
              {t(
                'The AI service does not offer this model: it was trained on different inputs than live estimates provide (for example, rain level).',
              )}
            </p>
          {:else if test?.uncertainty}
            <ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label={t('Held-out test days')}>
              <StatCard
                label={t('Baseline error (MAE)')}
                value={seconds(test.baseline.maeSeconds)}
                detail="each test trip weighted equally"
              />
              <StatCard
                label={t('Model error (MAE)')}
                value={seconds(test.model.maeSeconds)}
                detail="each test trip weighted equally"
              />
              <StatCard
                label={t('Improvement')}
                value={share(test.improvementPercent)}
                detail={test.met ? 'Criterion met: lower MAE than the baseline' : 'Criterion not met'}
              />
              <StatCard
                label={t('RMSE baseline / model')}
                value={`${seconds(test.baseline.rmseSeconds)} / ${seconds(test.model.rmseSeconds)}`}
                detail="large errors weigh more"
              />
            </ul>
            <div class="mt-5">
              <BarChart
                title={t('Average error by time remaining (seconds, lower is better)')}
                rowTitle="Time remaining"
                labels={test.byRemaining.map((bucket) => bucket.remaining)}
                series={[
                  { label: 'Baseline', data: test.byRemaining.map((bucket) => Math.round(bucket.baseline.maeSeconds)) },
                  { label: 'LightGBM model', data: test.byRemaining.map((bucket) => Math.round(bucket.model.maeSeconds)) },
                ]}
                stacked={false}
              />
            </div>
            <p class="mt-4 text-sm" data-testid="model-horizon">
              {#if model.horizonSeconds === null}
                {t('Used for every stop: in its test it is better than the baseline at every time remaining.')}
              {:else}
                {t(
                  'Used up to {minutes} min ahead. Further stops keep the baseline, because in its test this model is not better there.',
                  { minutes: Math.round(model.horizonSeconds / 60) },
                )}
              {/if}
            </p>
            <p class="mt-4 text-sm text-muted">
              {t(
                '{days} test days, {trips} trips. 95 % range of the improvement from resampling whole days: {low} s to {high} s',
                {
                  days: test.uncertainty.days,
                  trips: model.trips?.test ?? '–',
                  low: test.uncertainty.differenceSeconds95[0],
                  high: test.uncertainty.differenceSeconds95[1],
                },
              )}{test.uncertainty.differenceSeconds95[0] < 0 ? t(', so the improvement is not certain') : ''}. {t(
                'Dataset {dataset}; trained {at}.',
                { dataset: model.dataset?.name ?? '–', at: formatDateTime(model.trainedAt) },
              )}
            </p>
            <p class="mt-1 text-sm text-muted">{model.notice}</p>
          {/if}
          {#if session.can('settings.manage')}
            <div class="mt-4 flex gap-3">
              {#if model.status === 'active'}
                <Button busy={busy === model.version} onclick={() => change(model, false)}>{t('Stop using it')}</Button>
              {:else if model.criterionMet && model.offered !== false}
                <Button kind="primary" busy={busy === model.version} onclick={() => change(model, true)}>
                  {t('Use for live estimates')}
                </Button>
              {/if}
            </div>
          {/if}
        </Card>
      {:else}
        <Message
          tone="neutral"
          title={t('No model yet')}
          text="Live arrival times use the shared baseline until a model is trained and activated."
        />
      {/each}

      <Card title={t('Estimates made live (last {days} days)', { days: live.days })}>
        {#if live.byMethod.length}
          <ul class="grid gap-4 sm:grid-cols-2" aria-label={t('Live estimates')}>
            {#each live.byMethod as row (row.method)}
              <StatCard
                label={row.method === 'model' ? 'AI model' : 'Baseline'}
                value={seconds(row.maeSeconds)}
                detail={`average error over ${row.estimates} estimates on ${row.trips} completed trips; RMSE ${seconds(row.rmseSeconds)}`}
              />
            {/each}
          </ul>
        {:else}
          <p class="text-sm text-muted">
            {t(
              'No completed trip with estimates in this period yet ({completedTrips} completed trips). The figures appear once trips run to the end.',
              { completedTrips: live.completedTrips },
            )}
          </p>
        {/if}
      </Card>
    </div>
  {/snippet}
</Loadable>
