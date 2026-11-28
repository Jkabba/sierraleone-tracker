// Shared geography for Sierra Leone. Coordinates are [longitude, latitude].
// Both outlines are APPROXIMATE and for display only – not legal boundaries.

window.SL_GEO = {
  centre: [8.3, -12.6],          // [lat, lon] for the map view
  lungi:  [8.6164, -13.1955],    // Freetown International Airport (FNA / GFLL)

  // Land border (simplified, from Natural Earth public-domain data)
  land: [
    [-11.4388, 6.7859], [-11.7082, 6.8601], [-12.4281, 7.2629], [-12.9490, 7.7986],
    [-13.1240, 8.1639], [-13.2466, 8.9030], [-12.7120, 9.3427], [-12.5967, 9.6202],
    [-12.4259, 9.8358], [-12.1503, 9.8586], [-11.9173, 10.0470], [-11.1175, 10.0459],
    [-10.8392, 9.6882], [-10.6224, 9.2679], [-10.6548, 8.9772], [-10.4943, 8.7155],
    [-10.5055, 8.3489], [-10.2301, 8.4062], [-10.6956, 7.9395], [-11.1467, 7.3967],
    [-11.1998, 7.1058], [-11.4388, 6.7859]
  ],

  // Sea area out to roughly 200 nautical miles (Exclusive Economic Zone), rough sketch
  sea: [
    [-13.30, 9.03], [-16.10, 9.03], [-16.10, 7.40], [-14.90, 6.10],
    [-13.40, 5.10], [-11.45, 6.80], [-12.43, 7.26], [-12.95, 7.80],
    [-13.12, 8.16], [-13.30, 9.03]
  ]
};

// Is [lon, lat] inside polygon? (ray casting)
window.SL_GEO.inside = function (lon, lat, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
window.SL_GEO.inArea = function (lon, lat) {
  return this.inside(lon, lat, this.land) || this.inside(lon, lat, this.sea);
};
