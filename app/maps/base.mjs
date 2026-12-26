#!/usr/bin/env node
// The stand in for the free base map, so everything can be built without the internet service.
import { join } from 'node:path';
import { python, tool, MAPS } from './tool.mjs';
python('base.py', MAPS);
tool('tippecanoe', ['-q', '-f', '-o', join(MAPS, 'base.pmtiles'), '-Z0', '-z10', '-S3', '-r1', '--drop-smallest-as-needed', join(MAPS, 'base.geojsonl')]);
