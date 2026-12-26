<script>
  import { t } from '../i18n/index.svelte.js';
  import L from 'leaflet';
  import Locate from '@lucide/svelte/icons/locate';
  import { createMap, markerIcon, popup, toLeaflet } from '../utils/map.js';
  import { formatDateTime } from '../utils/format.js';
  import { isLive } from '../utils/tracking.js';
  import Button from './Button.svelte';

  /**
   * The bus of one child, its own stop and the school. The route and other stops are not known here at all.
   *
   * The marker glides from one received position to the next. It stops there: no position is ever made up.
   */
  let { leg, ...places } = $props();
  // The page counts seconds. Only real changes of these values touch the map.
  const stop = $derived(places.stop);
  const school = $derived(places.school);
  const evening = $derived(leg?.direction === 'evening');
  const GLIDE_MS = 1200;
  /** Further than this is a new place, not a movement to show. */
  const JUMP_METERS = 3000;

  let map = $state.raw();
  let layer;
  let bus = null;
  let frame = 0;
  const position = $derived(leg?.tracking ? leg.position : null);
  const live = $derived(Boolean(position) && isLive(leg.freshness));
  const points = () => [stop?.location, school?.location, position?.location].filter(Boolean).map(toLeaflet);

  function showMap(element) {
    const all = points();
    const bounds = L.latLngBounds(all).pad(0.2);
    const created = createMap(
      element,
      [bounds.getWest() - 0.01, bounds.getSouth() - 0.01, bounds.getEast() + 0.01, bounds.getNorth() + 0.01],
      {
        outline: false,
      },
    );
    layer = L.layerGroup().addTo(created);
    map = created;
    return () => {
      cancelAnimationFrame(frame);
      created.stop();
      created.remove();
      bus = null;
    };
  }
  const showAll = () => map.fitBounds(L.latLngBounds(points()), { padding: [50, 50], maxZoom: 16, animate: false });

  $effect(() => {
    if (!map) return;
    layer.clearLayers();
    for (const [place, kind, label] of [
      [stop, evening ? 'drop_off' : 'pickup', t('Your stop')],
      [school, 'school', t('School')],
    ])
      if (place)
        L.marker(toLeaflet(place.location), {
          icon: markerIcon(kind),
          title: `${t(label)}: ${place.name}`,
          alt: `${t(label)}: ${place.name}`,
        })
          .bindPopup(popup(place.name, label))
          .addTo(layer);
  });

  const icon = (current, heading) =>
    L.divIcon({
      className: 'map-symbol',
      html: `<span class="bus-marker ${current ? '' : 'bus-marker-stale'}">${
        current && Number.isFinite(heading)
          ? `<span class="bus-heading" style="transform: rotate(${Math.round(heading)}deg)"></span>`
          : ''
      }Bus</span>`,
      iconSize: [40, 40],
    });

  function moveTo(target) {
    cancelAnimationFrame(frame);
    const from = bus.getLatLng();
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden;
    if (calm || map.distance(from, target) > JUMP_METERS) return bus.setLatLng(target);
    const started = performance.now();
    const step = (time) => {
      const share = Math.min(1, Math.max(0, (time - started) / GLIDE_MS));
      bus?.setLatLng([from.lat + (target.lat - from.lat) * share, from.lng + (target.lng - from.lng) * share]);
      if (share < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  $effect(() => {
    if (!map) return;
    if (!position) {
      cancelAnimationFrame(frame);
      bus?.remove();
      bus = null;
      return;
    }
    const target = L.latLng(toLeaflet(position.location));
    const label = live ? t('Your bus, current position') : t('Your bus, old position, not live');
    if (bus) {
      if (live) moveTo(target);
      else {
        cancelAnimationFrame(frame);
        bus.setLatLng(target);
      }
      bus.setIcon(icon(live, position.heading));
      bus.getElement()?.setAttribute('title', label);
      bus.getElement()?.setAttribute('aria-label', label);
    } else {
      bus = L.marker(target, { icon: icon(live, position.heading), title: label, alt: label, zIndexOffset: 2000 }).addTo(map);
      showAll();
    }
    if (!map.getBounds().pad(-0.05).contains(target)) map.panTo(target, { animate: false });
  });
</script>

<div
  {@attach showMap}
  role="region"
  aria-label={t('Map of your bus')}
  data-position-at={leg?.freshness.recordedAt}
  class="isolate h-80 w-full rounded-xl border border-line sm:h-96 lg:h-[30rem]"
></div>
<div class="mt-3 flex flex-wrap items-center justify-between gap-3">
  <ul class="flex flex-wrap gap-x-5 gap-y-2 text-sm" aria-label={t('Map symbols')}>
    {#if position}
      <li class="flex items-center gap-2">
        <span class={['bus-marker', !live && 'bus-marker-stale']} style="width:26px;height:26px;font-size:9px">{t('Bus')}</span>
        {live
          ? t('Your bus')
          : leg.freshness.recordedAt
            ? t('Last seen {time}', { time: formatDateTime(leg.freshness.recordedAt) })
            : t('Old position, not live')}
      </li>
    {/if}
    <li class="flex items-center gap-2">
      <span class="map-marker map-marker-{evening ? 'drop_off' : 'pickup'}"></span>{t('Your stop')}
    </li>
    <li class="flex items-center gap-2"><span class="map-marker map-marker-school"></span>{t('School')}</li>
  </ul>
  <Button icon={Locate} onclick={showAll}>{position ? t('Show bus') : t('Show all')}</Button>
</div>
