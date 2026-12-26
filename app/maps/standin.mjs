#!/usr/bin/env node
// Makes stand in files with the same shape as HydroBASINS level 8 and HydroRIVERS, from open heights and Natural
// Earth rivers. They are close to the truth but not exact. The real files replace them with one command.
import { python } from './tool.mjs';
import { MAPS } from './tool.mjs';
python('standin_grid.py', MAPS);
await import('./standin_flow.mjs');
python('standin_shapes.py', MAPS);
