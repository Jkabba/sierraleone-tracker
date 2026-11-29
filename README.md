# Sierra Leone Sky & Sea

A free, live map of the planes and ships being tracked in and around Sierra Leone.

**Live site:** https://jkabba.github.io/sierraleone-tracker/

- **Planes:** positions from adsb.lol (with airplanes.live as a backup); routes, operators and photos from adsbdb.
- **Ships:** VesselFinder's free embedded map.
- **3-day history:** recorded every few minutes by GitHub Actions (`collector/collect.py`) and stored on the `data` branch.

No server is needed. Ship history needs a free AISStream key saved as the `AISSTREAM_API_KEY` repository secret. See [SETUP-GUIDE.md](SETUP-GUIDE.md) for details and known limits.
