import test from 'node:test';
import assert from 'node:assert/strict';
import { readRepoFile, readAllUiJs } from '../helpers/sources.js';

test('src/main.js is a slim boot entry (<220 lines) and src/ui views wire Study Notes, 4-route Smarty, and Guide Mode', () => {
  const mainLines = readRepoFile('src/main.js').trim().split('\n').length;
  assert.ok(mainLines < 220, 'src/main.js should be < 220 lines, got ' + mainLines);

  const ui = readAllUiJs();
  assert.match(ui, /routeSmartyRequest/);
  assert.match(ui, /mountHandwritingCanvases/);
  assert.match(ui, /scanDocumentFlow/);
  assert.match(ui, /createGuideController/);
});
