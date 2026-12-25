<script>
  import { t } from '../i18n/index.svelte.js';
  import { api } from '../services/api.js';
  import Button from './Button.svelte';

  /**
   * Finds a public place in the city by name (Nominatim, OpenStreetMap) and uses its position. It searches only
   * when asked: the public server does not allow search-as-you-type. It sits inside the location form, so it is
   * not a form of its own.
   */
  let { onchoose, latitude, longitude, onaddress } = $props();
  let text = $state('');
  let busy = $state(false);
  let answer = $state.raw(null);
  let problem = $state('');

  async function search() {
    if (text.trim().length < 3) return void (problem = 'Type at least 3 letters.');
    [busy, problem] = [true, ''];
    try {
      answer = await api.searchPlaces(text);
      if (!answer.results.length) problem = 'No public place with this name in the city.';
    } catch (error) {
      [answer, problem] = [null, error.message];
    } finally {
      busy = false;
    }
  }
  async function lookUp() {
    [busy, problem] = [true, ''];
    try {
      const { result } = await api.placeAt(latitude, longitude);
      if (result?.address) onaddress?.(result.address);
      else problem = 'No address is known at this position.';
    } catch (error) {
      problem = error.message;
    } finally {
      busy = false;
    }
  }
</script>

<div class="mb-4 space-y-3">
  <div class="flex flex-wrap items-end gap-3">
    <label class="min-w-56 flex-1 text-sm font-medium">
      {t('Find a public place')}
      <input
        class="mt-1 block min-h-11 w-full rounded-lg border border-line px-3"
        maxlength="120"
        placeholder={t('For example: Gandhipuram bus stand')}
        bind:value={text}
        onkeydown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            search();
          }
        }}
      />
    </label>
    <Button type="button" {busy} onclick={search}>{t('Search')}</Button>
    {#if onaddress && latitude && longitude}
      <Button type="button" {busy} onclick={lookUp}>{t('Address of the chosen position')}</Button>
    {/if}
  </div>
  <p class="text-xs text-muted">
    {t(
      "Search for a school, bus stop, landmark or street: never a family's home address, e-mail or phone number. The text is sent to OpenStreetMap's public search.",
    )}
  </p>
  {#if problem}<p class="text-sm text-bad-700" role="alert">{problem}</p>{/if}
  {#if answer?.results.length}
    <ul class="divide-y divide-line rounded-lg border border-line" aria-label={t('Places found')}>
      {#each answer.results as place (`${place.latitude},${place.longitude},${place.address}`)}
        <li class="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
          <span>
            <span class="font-medium">{place.name || 'Unnamed place'}</span>
            <span class="block text-muted">{place.address}</span>
          </span>
          <Button type="button" onclick={() => onchoose(place)}>{t('Use this place')}</Button>
        </li>
      {/each}
    </ul>
    <p class="text-xs text-muted">
      {t('Search by Nominatim. Data')}
      <a class="text-brand-700 underline" href={answer.licenceUrl} target="_blank" rel="noopener">{answer.attribution}</a>,
      {answer.licence}.
    </p>
  {/if}
</div>
