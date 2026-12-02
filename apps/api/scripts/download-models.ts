/** Fetch the background-removal model ahead of time (otherwise the API downloads it on first start). */
import { ensureModel } from '../src/lib/cutout.js';

const file = await ensureModel();
console.log(`Background-removal model ready: ${file}`);
