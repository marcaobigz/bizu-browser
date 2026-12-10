import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryByTab, totalMemoryMb } from '../src/main/memory/memory';

test('liga cada aba à memória do seu processo, em MB', () => {
  const result = memoryByTab(
    [
      { tabId: 1, pid: 100 },
      { tabId: 2, pid: 200 },
      { tabId: 3, pid: 999 }, // processo ainda não apareceu nas métricas
    ],
    [
      { pid: 100, workingSetSizeKb: 150 * 1024 },
      { pid: 200, workingSetSizeKb: 80.4 * 1024 },
      { pid: 1, workingSetSizeKb: 300 * 1024 }, // processo principal
    ],
  );
  assert.deepEqual(result, { 1: 150, 2: 80 });
});

test('soma a memória de todos os processos', () => {
  assert.equal(totalMemoryMb([{ pid: 1, workingSetSizeKb: 1024 }, { pid: 2, workingSetSizeKb: 2048 }]), 3);
  assert.equal(totalMemoryMb([]), 0);
});
