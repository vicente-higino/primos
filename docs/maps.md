# Offline maps

The server reads **app/data/maps**. These generated files are intentionally outside Git. Copy that entire folder to another on-site installation or build it using the steps below. The API hosts compressed vector tiles, metadata and staff-only address lookup. MapLibre, the worker, icons, styling and Noto Sans are bundled locally. Browsers need WebGL 2 to render the map. Manual address, coordinates and area controls remain available if rendering or map data is unavailable. Clients still need access to the on-site server.

## Build or update a map

From **app/** after npm ci, use PowerShell 7, Node 26 and 64-bit Python with the Windows py launcher. Python 3.14 was used for verification. Initial setup needs internet to download the public extract and isolated Python dependencies. The API itself needs neither Python nor internet for these features.

~~~powershell
pwsh -NoProfile -File scripts/maps.ps1
# To fetch a newer state extract instead of using the cached one
pwsh -NoProfile -File scripts/maps.ps1 -Refresh
# Or use an existing Rio de Janeiro state extract
pwsh -NoProfile -File scripts/maps.ps1 -Extract C:\maps\rio.osm.pbf
~~~

Run one command at a time. The script checks the publisher checksum for downloads and stages a new directory under **data/map-build/**. In a maintenance window stop the API, rename any current **data/maps** to a dated backup, then move the staged **maps** directory printed by the script to **data/maps**. Restart the API to reload the street index and reload the clients. Check **/api/map/info**, a familiar street, a house number and an area boundary. Restore the previous directory and restart if needed. The map import makes no database changes.

The source is the [OpenStreetMap France state extract](https://download.openstreetmap.fr/extracts/south-america/brazil/southeast/) for Rio de Janeiro, © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The derived tile and address databases are available under the same license. Keep attribution and these build scripts when redistributing them. The importer selects features in the metro bounding box (44.10°W–42.45°W, 23.20°S–22.15°S), creates zoom 9–15 tiles with overzoom to 19 and uses administrative polygons for locality names. It skips incomplete boundaries. House numbers, buildings, water features and district names depend on source coverage. Times are configured estimates without traffic or routing.
