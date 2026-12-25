<script>
  import { t } from '../i18n/index.svelte.js';
  import L from 'leaflet';
  import { createMap, markerIcon, popup, toLeaflet } from '../utils/map.js';

  /**
   * One trip on the map: the road shape, its points in order (grey once passed), the bus and, for the history,
   * the recorded track with a marker that can be moved along it.
   *
   * "live" says whether the position is current. An old position is drawn hollow, never as a moving bus.
   */
  let {
    trip,
    shape,
    position = null,
    live = false,
    trail = [],
    replay = null,
    serviceArea,
    height = 'h-80 lg:h-[28rem]',
  } = $props();

  let map = $state.raw();
  let layer;
  let busLayer;

  function showMap(element) {
    const [longitudes, latitudes] = [0, 1].map((axis) => trip.points.map((point) => point.location[axis]));
    const area = serviceArea ?? [
      Math.min(...longitudes) - 0.02,
      Math.min(...latitudes) - 0.02,
      Math.max(...longitudes) + 0.02,
      Math.max(...latitudes) + 0.02,
    ];
    const created = createMap(element, area, { outline: false });
    layer = L.layerGroup().addTo(created);
    busLayer = L.layerGroup().addTo(created);
    map = created;
    return () => {
      created.stop();
      created.remove();
    };
  }
  const done = (state) => ['departed', 'skipped', 'passed'].includes(state);
  const numbered = (point, number) =>
    L.divIcon({
      className: 'map-symbol',
      html: `<span class="route-stop route-stop-${trip.direction} ${done(point.state) ? 'route-stop-done' : ''}">${number}</span>`,
      iconSize: [30, 30],
    });
  const lineStyle = { morning: { color: '#16699b' }, evening: { color: '#b85f0e', dashArray: '10 8' } };

  $effect(() => {
    if (!map) return;
    layer.clearLayers();
    if (shape?.geometry) {
      const line = shape.geometry.coordinates.map(toLeaflet);
      L.polyline(line, { color: '#fff', weight: 8, interactive: false }).addTo(layer);
      L.polyline(line, { ...lineStyle[trip.direction], weight: 4, interactive: false }).addTo(layer);
    }
    if (trail.length > 1)
      L.polyline(
        trail.map((point) => toLeaflet(point.location)),
        { color: '#16232e', weight: 3, opacity: 0.7, dashArray: '2 6', interactive: false },
      ).addTo(layer);
    let number = 0;
    for (const point of trip.points) {
      const label = `${point.name}, ${point.kind === 'school' ? 'school' : `stop`}${done(point.state) ? ', passed' : ''}`;
      const icon = point.kind === 'school' ? markerIcon('school') : numbered(point, (number += 1));
      L.marker(toLeaflet(point.location), { icon, title: label, alt: label, zIndexOffset: point.kind === 'school' ? 1000 : 500 })
        .bindPopup(popup(point.name, point.kind === 'school' ? 'School' : `Stop ${number}`))
        .addTo(layer);
    }
  });

  const busIcon = (stale, heading) =>
    L.divIcon({
      className: 'map-symbol',
      html: `<span class="bus-marker ${stale ? 'bus-marker-stale' : ''}">${
        !stale && Number.isFinite(heading)
          ? `<span class="bus-heading" style="transform: rotate(${Math.round(heading)}deg)"></span>`
          : ''
      }Bus</span>`,
      iconSize: [40, 40],
    });

  $effect(() => {
    if (!map) return;
    busLayer.clearLayers();
    const shown = replay ?? position;
    if (!shown?.location) return;
    const stale = replay ? false : !live;
    const label = replay ? 'Bus at the chosen moment' : stale ? 'Last known position, not current' : 'Bus, current position';
    L.marker(toLeaflet(shown.location), {
      icon: busIcon(stale, shown.heading),
      title: label,
      alt: label,
      zIndexOffset: 2000,
    }).addTo(busLayer);
    if (Number.isFinite(shown.accuracy) && shown.accuracy > 30)
      L.circle(toLeaflet(shown.location), {
        radius: shown.accuracy,
        color: '#16699b',
        weight: 1,
        fillOpacity: 0.08,
        interactive: false,
      }).addTo(busLayer);
  });

  // Fit the view once, when the shape arrives, and again for another trip.
  let fitted = null;
  $effect(() => {
    if (!map || !trip || fitted === trip.id) return;
    const places = [...trip.points.map((point) => point.location), ...(position?.location ? [position.location] : [])];
    map.fitBounds(L.latLngBounds(places.map(toLeaflet)), { padding: [40, 40], maxZoom: 15, animate: false });
    fitted = trip.id;
  });
</script>

<div
  {@attach showMap}
  role="region"
  aria-label={t('Map of the trip')}
  class="isolate w-full rounded-xl border border-line {height}"
></div>
<ul class="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm" aria-label={t('Map symbols')}>
  <li class="flex items-center gap-2">
    <span class="bus-marker" style="width:26px;height:26px;font-size:9px">{t('Bus')}</span>{t('Current position')}
  </li>
  <li class="flex items-center gap-2">
    <span class="bus-marker bus-marker-stale" style="width:26px;height:26px;font-size:9px">{t('Bus')}</span>{t(
      'Old position, not live',
    )}
  </li>
  <li class="flex items-center gap-2">
    <span class="route-stop route-stop-{trip.direction} route-stop-done">1</span>{t('Passed')}
  </li>
  {#if trail.length > 1}<li class="flex items-center gap-2">
      <span class="inline-block w-6 border-t-2 border-dotted border-ink"></span>{t('Recorded track')}
    </li>{/if}
</ul>
