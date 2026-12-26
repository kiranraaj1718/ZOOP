<script>
  import { t } from '../i18n/index.svelte.js';
  import L from 'leaflet';
  import { createMap, toLeaflet } from '../utils/map.js';
  import { formatAgo } from '../utils/format.js';
  import { TRACKING_STATE } from '../utils/labels.js';

  /**
   * All running buses. A bus whose position is current is filled; one whose position is old is hollow and
   * marked, so nobody takes an old position for a moving bus. The chosen trip shows its road and its points.
   */
  let { items, selected = null, shape = null, serviceArea, onselect } = $props();

  let map = $state.raw();
  let busLayer;
  let routeLayer;
  // Leaflet markers, changed in place; nothing on the page reads this.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const markers = new Map();

  function showMap(element) {
    const created = createMap(element, serviceArea);
    routeLayer = L.layerGroup().addTo(created);
    busLayer = L.layerGroup().addTo(created);
    map = created;
    return () => {
      created.stop();
      created.remove();
      markers.clear();
    };
  }

  const isLive = (item) => ['live', 'delayed'].includes(item.tracking.state);
  const shortName = (name) => name.replace(/^Bus\s*/i, '').slice(0, 4) || 'Bus';
  const iconOf = (item) =>
    L.divIcon({
      className: 'map-symbol',
      html: `<span class="bus-marker ${isLive(item) ? '' : 'bus-marker-stale'} ${item.id === selected ? 'bus-marker-selected' : ''}">${
        isLive(item) && Number.isFinite(item.tracking.position.heading)
          ? `<span class="bus-heading" style="transform: rotate(${Math.round(item.tracking.position.heading)}deg)"></span>`
          : ''
      }${shortName(item.bus.name)}</span>`,
      iconSize: [40, 40],
    });
  const describe = (item) =>
    `${item.bus.name}, ${item.route.name}. ${t(TRACKING_STATE[item.tracking.state].label)}, updated ${formatAgo(item.tracking.ageSeconds)}`;

  // Markers move instead of being drawn again, so the map stays calm with many buses.
  $effect(() => {
    if (!map) return;
    const shown = [];
    for (const item of items) {
      const place = item.tracking.position?.location;
      if (!place) continue;
      shown.push(item.id);
      const existing = markers.get(item.id);
      if (existing) {
        existing.setLatLng(toLeaflet(place));
        existing.setIcon(iconOf(item));
        existing.options.title = describe(item);
        existing.getElement()?.setAttribute('title', describe(item));
      } else {
        const marker = L.marker(toLeaflet(place), {
          icon: iconOf(item),
          title: describe(item),
          alt: describe(item),
          riseOnHover: true,
        });
        marker.on('click', () => onselect?.(item.id));
        marker.addTo(busLayer);
        markers.set(item.id, marker);
      }
    }
    for (const [id, marker] of markers)
      if (!shown.includes(id)) {
        marker.remove();
        markers.delete(id);
      }
  });

  $effect(() => {
    if (!map) return;
    routeLayer.clearLayers();
    const item = items.find((entry) => entry.id === selected);
    if (!item) return;
    if (shape?.geometry) {
      const line = shape.geometry.coordinates.map(toLeaflet);
      const style = item.direction === 'morning' ? { color: '#16699b' } : { color: '#b85f0e', dashArray: '10 8' };
      L.polyline(line, { color: '#fff', weight: 8, interactive: false }).addTo(routeLayer);
      L.polyline(line, { ...style, weight: 4, interactive: false }).addTo(routeLayer);
    }
    let number = 0;
    for (const point of item.points) {
      const passed = ['departed', 'skipped', 'passed'].includes(point.state);
      const text = point.kind === 'school' ? 'S' : String((number += 1));
      const label = `${point.name}${passed ? ', passed' : ', ahead'}`;
      L.marker(toLeaflet(point.location), {
        icon: L.divIcon({
          className: 'map-symbol',
          html: `<span class="route-stop route-stop-${item.direction} ${passed ? 'route-stop-done' : ''}">${text}</span>`,
          iconSize: [30, 30],
        }),
        ...{ title: label, alt: label, keyboard: false },
      }).addTo(routeLayer);
    }
  });
</script>

<div
  {@attach showMap}
  role="region"
  aria-label={t('Map of the running buses')}
  class="isolate h-[26rem] w-full rounded-xl border border-line lg:h-[36rem]"
></div>
<ul class="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm" aria-label={t('Map symbols')}>
  <li class="flex items-center gap-2">
    <span class="bus-marker" style="width:26px;height:26px;font-size:9px">7</span>{t('Current position')}
  </li>
  <li class="flex items-center gap-2">
    <span class="bus-marker bus-marker-stale" style="width:26px;height:26px;font-size:9px">7</span>{t('Old position: not live')}
  </li>
  <li class="flex items-center gap-2">
    <span class="route-stop route-stop-morning route-stop-done">1</span>{t('Passed stop of the chosen trip')}
  </li>
</ul>
