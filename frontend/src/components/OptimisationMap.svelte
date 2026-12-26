<script>
  import L from 'leaflet';
  import { createMap, markerIcon, popup, toLeaflet } from '../utils/map.js';
  import { routeColour } from '../utils/routeColours.js';

  /**
   * Many routes of one plan on one map, each in the colour of its bus. A chosen route is drawn on top with
   * numbered locations; the others fade. A route without a road shape from OSRM is drawn as thin dotted
   * straight lines and the legend says so: straight lines are never shown as roads.
   */
  let { label, direction, school, routes, highlight = null, onpick, height = 'h-80 lg:h-[28rem]' } = $props();

  let map = $state.raw();
  let layer;

  function showMap(element) {
    const area = [...school.location.map((value) => value - 0.1), ...school.location.map((value) => value + 0.1)];
    const created = createMap(element, area, { outline: false });
    layer = L.layerGroup().addTo(created);
    map = created;
    return () => {
      created.stop();
      created.remove();
    };
  }

  const numbered = (number, colour) =>
    L.divIcon({
      className: 'map-symbol',
      html: `<span class="route-stop" style="background:${colour}">${number}</span>`,
      iconSize: [30, 30],
    });
  const straight = $derived(routes.some((route) => !route.geometry));

  $effect(() => {
    if (!map) return;
    layer.clearLayers();
    const ordered = highlight
      ? [...routes.filter((r) => r.vehicleId !== highlight), ...routes.filter((r) => r.vehicleId === highlight)]
      : routes;
    for (const route of ordered) {
      const colour = routeColour(route.colour);
      const chosen = highlight === route.vehicleId;
      const faded = highlight && !chosen;
      const places = route.stops.filter((stop) => stop.location).map((stop) => stop.location);
      const line = route.geometry
        ? route.geometry.coordinates
        : direction === 'morning'
          ? [...places, school.location]
          : [school.location, ...places];
      const shape = L.polyline(line.map(toLeaflet), {
        color: colour,
        weight: chosen ? 6 : route.geometry ? 4 : 2,
        opacity: faded ? 0.2 : 0.9,
        ...(!route.geometry && { dashArray: '2 6' }),
      }).addTo(layer);
      if (onpick) shape.on('click', () => onpick(route.vehicleId));
      route.stops.forEach((stop, index) => {
        if (!stop.location) return;
        const text = `${route.busCode ?? ''} stop ${index + 1}: ${stop.name}`;
        const detail = `${stop.students.length} ${stop.students.length === 1 ? 'student' : 'students'}`;
        if (chosen)
          L.marker(toLeaflet(stop.location), {
            icon: numbered(index + 1, colour),
            title: text,
            alt: text,
            zIndexOffset: 500 - index,
          })
            .bindPopup(popup(text, detail))
            .addTo(layer);
        else
          L.circleMarker(toLeaflet(stop.location), {
            ...{ radius: 5, color: '#fff', weight: 1, fillColor: colour, fillOpacity: faded ? 0.25 : 0.95 },
          })
            .bindPopup(popup(text, detail))
            .addTo(layer);
      });
    }
    L.marker(toLeaflet(school.location), {
      ...{ icon: markerIcon('school'), title: school.name, alt: school.name },
      zIndexOffset: 1000,
    })
      .bindPopup(popup(school.name, direction === 'morning' ? 'End of every route' : 'Start of every route'))
      .addTo(layer);
  });

  // The view is set when another plan is shown, not while somebody looks around.
  const shown = $derived(routes.map((route) => route.vehicleId).join());
  $effect(() => {
    if (!map || !shown) return;
    const points = [school.location, ...routes.flatMap((route) => route.stops.filter((s) => s.location).map((s) => s.location))];
    map.fitBounds(L.latLngBounds(points.map(toLeaflet)), { padding: [30, 30], maxZoom: 15, animate: false });
  });
</script>

<div {@attach showMap} role="region" aria-label={label} class="isolate w-full rounded-xl border border-line {height}"></div>
<p class="mt-2 text-sm text-muted">
  Colours stand for buses, the same in both maps. {#if straight}Dotted lines: the road map could not draw the road shape; they are
    straight lines between the locations, not roads.{/if}
</p>
