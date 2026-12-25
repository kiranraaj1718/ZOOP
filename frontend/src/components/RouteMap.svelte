<script>
  import { t } from '../i18n/index.svelte.js';
  import L from 'leaflet';
  import { createMap, markerIcon, popup, toLeaflet } from '../utils/map.js';

  /**
   * A route with its numbered locations in order. Morning and evening differ in colour and in the line:
   * solid in the morning, dashed in the evening. "others" are locations that can be added by a click.
   */
  let { direction, school, stops, geometry, serviceArea, others = [], onadd, height = 'h-96 lg:h-[32rem]' } = $props();

  let map = $state.raw();
  let layer;

  function showMap(element) {
    const area = serviceArea ?? [...school.location.map((value) => value - 0.1), ...school.location.map((value) => value + 0.1)];
    const created = createMap(element, area, { outline: Boolean(serviceArea) });
    layer = L.layerGroup().addTo(created);
    map = created;
    return () => {
      created.stop(); // A running animation would go on after the map is gone.
      created.remove();
    };
  }
  const numbered = (number, kind) =>
    L.divIcon({
      className: 'map-symbol',
      html: `<span class="route-stop route-stop-${direction} ${kind}">${number}</span>`,
      iconSize: [30, 30],
    });
  const lineStyle = { morning: { color: '#16699b' }, evening: { color: '#b85f0e', dashArray: '10 8' } };

  $effect(() => {
    if (!map) return;
    layer.clearLayers();
    for (const stop of others) {
      const marker = L.marker(toLeaflet(stop.location), {
        ...{ icon: markerIcon('both'), title: `Add ${stop.name}`, alt: `Add ${stop.name}`, opacity: 0.75 },
        keyboard: false, // The list beside the map does the same for keyboard users.
      });
      marker.on('click', () => onadd(stop)).addTo(layer);
    }
    if (geometry) {
      const line = geometry.coordinates.map(toLeaflet);
      L.polyline(line, { color: '#fff', weight: 8, interactive: false }).addTo(layer);
      L.polyline(line, { ...lineStyle[direction], weight: 4, interactive: false }).addTo(layer);
    }
    const last = stops.length - 1;
    stops.forEach((stop, index) => {
      const isStart = direction === 'morning' && index === 0;
      const isEnd = direction === 'evening' && index === last;
      const role = isStart ? 'first location' : isEnd ? 'last location' : direction === 'morning' ? 'pickup' : 'drop-off';
      const name = `${index + 1}. ${stop.name}, ${role}`;
      L.marker(toLeaflet(stop.location), {
        ...{ icon: numbered(index + 1, isStart ? 'route-start' : isEnd ? 'route-end' : ''), title: name, alt: name },
        zIndexOffset: 500 - index,
      })
        .bindPopup(popup(`${index + 1}. ${stop.name}`, role))
        .addTo(layer);
    });
    const schoolRole = direction === 'morning' ? 'end of the route' : 'start of the route';
    L.marker(toLeaflet(school.location), {
      ...{ icon: markerIcon('school'), title: `${school.name}, ${schoolRole}`, alt: `${school.name}, ${schoolRole}` },
      zIndexOffset: 1000,
    })
      .bindPopup(popup(school.name, schoolRole))
      .addTo(layer);
  });

  // The view follows the route only when locations come or go, not while somebody looks around.
  const shown = $derived(
    stops
      .map((stop) => stop.id)
      .toSorted()
      .join(),
  );
  $effect(() => {
    if (!map || !shown) return;
    const points = [...stops, school].map((place) => toLeaflet(place.location));
    map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 15, animate: false });
  });
</script>

<div
  {@attach showMap}
  role="region"
  aria-label={t('Map of the route')}
  class="isolate w-full rounded-xl border border-line {height}"
></div>
<ul class="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm" aria-label={t('Map symbols')}>
  <li class="flex items-center gap-2"><span class="map-marker map-marker-school"></span>{t('School')}</li>
  {#if direction === 'morning'}
    <li class="flex items-center gap-2"><span class="route-stop route-stop-morning route-start">1</span>{t('First location')}</li>
    <li class="flex items-center gap-2"><span class="route-stop route-stop-morning">2</span>{t('Pickup, solid line')}</li>
  {:else}
    <li class="flex items-center gap-2"><span class="route-stop route-stop-evening">1</span>{t('Drop-off, dashed line')}</li>
    <li class="flex items-center gap-2"><span class="route-stop route-stop-evening route-end">2</span>{t('Last location')}</li>
  {/if}
  {#if others.length > 0}
    <li class="flex items-center gap-2"><span class="map-marker map-marker-both opacity-75"></span>{t('Click to add')}</li>
  {/if}
</ul>
