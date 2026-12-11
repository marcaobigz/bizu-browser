import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeDownload, formatBytes, normalizeDownloads, overallProgress, safeFileName, uniqueFileName, type DownloadInfo } from '../src/main/downloads/downloads';

test('nome de arquivo seguro', () => {
  assert.equal(safeFileName('relatório: "final"?.pdf'), 'relatório_ _final__.pdf');
  assert.equal(safeFileName('CON.txt'), '_CON.txt');
  assert.equal(safeFileName('..'), 'download');
  assert.equal(safeFileName('nome. '), 'nome');
});

test('nome único na pasta', () => {
  const existing = new Set(['foto.jpg', 'foto (1).jpg', 'LEIAME']);
  assert.equal(uniqueFileName('foto.jpg', (n) => existing.has(n)), 'foto (2).jpg');
  assert.equal(uniqueFileName('LEIAME', (n) => existing.has(n)), 'LEIAME (1)');
  assert.equal(uniqueFileName('novo.zip', (n) => existing.has(n)), 'novo.zip');
});

const d = (over: Partial<DownloadInfo>): DownloadInfo => ({
  id: 1, url: 'https://a.com/x.zip', fileName: 'x.zip', path: '/tmp/x.zip', receivedBytes: 0, totalBytes: 0, state: 'progressing', startTime: 0, speed: 0, ...over,
});

test('textos e progresso', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1536), '1,5 KB');
  assert.equal(describeDownload(d({ receivedBytes: 1048576, totalBytes: 10485760, speed: 1048576 })), '1 MB de 10 MB, 9 s restante');
  assert.equal(describeDownload(d({ state: 'completed', totalBytes: 2048 })), '2 KB · concluído');
  assert.equal(overallProgress([d({ state: 'completed' })]), null);
  assert.equal(overallProgress([d({ receivedBytes: 50, totalBytes: 100 }), d({ receivedBytes: 0, totalBytes: 100 })]), 0.25);
});

test('download pela metade ao fechar vira interrompido', () => {
  const list = normalizeDownloads([d({ state: 'progressing' }), d({ id: 2, state: 'completed' }), { id: 'x' }]);
  assert.deepEqual(list.map((x) => x.state), ['interrupted', 'completed']);
});
