<script>
  import L from 'leaflet';
  import { createMap, markerIcon, toLeaflet } from '../utils/map.js';
  import Field from './Field.svelte';

  /**
   * Chooses a position: click the map, drag the marker, or type the coordinates. The fields do the same
   * as the map, so it can be used without a mouse.
   */
  let { longitude = $bindable(), latitude = $bindable(), serviceArea, kind = 'both', error } = $props();

  const round = (value) => Math.round(value * 1e6) / 1e6;
  const isSet = (value) => value !== '' && value !== null && value !== undefined;
  const position = $derived(isSet(longitude) && isSet(latitude) ? [Number(longitude), Number(latitude)] : null);
  let map = $state.raw();
  let marker;

  const choose = ({ lng, lat }) => ([longitude, latitude] = [round(lng), round(lat)]);
  function showMap(element) {
    const created = createMap(element, serviceArea);
    created.on('click', ({ latlng }) => choose(latlng));
    map = created;
    return () => {
      created.stop(); // A running animation would go on after the map is gone.
      created.remove();
      marker = undefined;
    };
  }
  $effect(() => {
    if (!map || !position || !position.every(Number.isFinite) || Math.abs(position[1]) > 90) return;
    const point = toLeaflet(position);
    if (marker) marker.setLatLng(point);
    else {
      marker = L.marker(point, { draggable: true, icon: markerIcon(kind), title: 'Chosen position', alt: 'Chosen position' });
      marker.on('dragend', () => choose(marker.getLatLng())).addTo(map);
      map.setView(point, 15, { animate: false });
    }
    if (!map.getBounds().contains(point)) map.panTo(point);
  });
</script>

<div class="space-y-4">
  <div>
    <p class="mb-2 text-sm text-muted">Click the map to set the position. Drag the marker to correct it.</p>
    <div
      {@attach showMap}
      role="region"
      aria-label="Map for choosing a position"
      class="isolate h-80 w-full rounded-xl border border-line"
    ></div>
  </div>
  <div class="grid gap-4 sm:grid-cols-2">
    <Field label="Latitude" type="number" step="any" min="-90" max="90" required bind:value={latitude} {error} />
    <Field label="Longitude" type="number" step="any" min="-180" max="180" required bind:value={longitude} />
  </div>
</div>
