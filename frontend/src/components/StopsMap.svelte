<script>
  import { t } from '../i18n/index.svelte.js';
  import L from 'leaflet';
  import { MarkerClusterGroup } from 'leaflet.markercluster';
  import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
  import { STOP_KIND } from '../utils/labels.js';
  import { createMap, markerIcon, popup, toLeaflet } from '../utils/map.js';

  /** Schools and stops. Stops that are close together are shown as a number until the map is enlarged. */
  let { serviceArea, schools, stops, focus = false, height = 'h-[26rem] lg:h-[38rem]' } = $props();

  const kindOf = (stop) => (stop.status === 'inactive' ? 'inactive' : stop.type);
  const kinds = $derived(Object.keys(STOP_KIND).filter((kind) => stops.some((stop) => kindOf(stop) === kind)));

  function showMap(element) {
    const map = createMap(element, serviceArea);
    const group = new MarkerClusterGroup({
      ...{ maxClusterRadius: 60, showCoverageOnHover: false, disableClusteringAtZoom: 15 },
      iconCreateFunction: (cluster) => {
        const count = cluster.getChildCount();
        return L.divIcon({ className: 'map-cluster', html: `<span>${count}</span>`, iconSize: [36, 36] });
      },
    });
    for (const stop of stops) {
      const kind = kindOf(stop);
      const name = `${stop.name}, ${STOP_KIND[kind].toLowerCase()}`;
      group.addLayer(
        L.marker(toLeaflet(stop.location), { icon: markerIcon(kind), title: name, alt: name }).bindPopup(
          popup(stop.name, `${stop.code}, ${STOP_KIND[kind].toLowerCase()}`, `#/stops/${stop.id}`),
        ),
      );
    }
    map.addLayer(group);
    for (const { name, location } of schools)
      L.marker(toLeaflet(location), { icon: markerIcon('school'), title: name, alt: name, zIndexOffset: 1000 })
        .bindPopup(popup(name, 'School'))
        .addTo(map);
    // One location is shown with its surroundings instead of the whole city.
    if (focus)
      map.fitBounds(L.latLngBounds([...stops, ...schools].map((place) => toLeaflet(place.location))), {
        maxZoom: 15,
        padding: [40, 40],
      });
    return () => {
      map.stop(); // A running animation would go on after the map is gone.
      map.remove();
    };
  }
</script>

<!-- isolate keeps Leaflet's own layers below menus and dialogs. -->
<div
  {@attach showMap}
  role="region"
  aria-label={t('Map of schools, pickup and drop-off locations')}
  class="isolate w-full rounded-xl border border-line {height}"
></div>
<ul class="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm" aria-label={t('Map symbols')}>
  <li class="flex items-center gap-2"><span class="map-marker map-marker-school"></span>{t('School')}</li>
  {#each kinds as kind (kind)}
    <li class="flex items-center gap-2"><span class="map-marker map-marker-{kind}"></span>{STOP_KIND[kind]}</li>
  {/each}
</ul>
