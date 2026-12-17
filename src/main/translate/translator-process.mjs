// Processo separado que traduz (roda o Bergamot, o tradutor do Firefox).
//
// O main.ts abre este processo só quando alguém clica em "Traduzir" e fecha
// depois de um minuto sem uso, então ele não gasta memória à toa.
// Este arquivo é JavaScript puro (não passa pelo TypeScript) porque o
// tradutor é um módulo ES e precisa ser carregado com import.
//
// Mensagens que chegam (do main.ts):
//   { type: 'init', cacheDir, models }          onde guardar e quais modelos aceitar
//   { type: 'translate', id, from, to, html }   lista de trechos em HTML
// Mensagens que saem:
//   { type: 'progress', id, status, message }
//   { type: 'result', id, html } ou { type: 'error', id, message }

import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { net } from 'electron';
import { BatchTranslator, TranslatorBacking } from '../../../vendor/bergamot/translator.js';

let cacheDir = '';
let models = {};
let translator = null;
let currentId = 0;

const send = (message) => process.parentPort.postMessage(message);
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/**
 * Igual ao do Bergamot, mas com duas diferenças de segurança:
 * - a lista de modelos é a fixa do Bizu (não baixa a lista da internet);
 * - cada arquivo é conferido pela impressão digital (sha256) e guardado no
 *   disco, para não baixar de novo.
 */
class BizuBacking extends TranslatorBacking {
  async loadModelRegistery() {
    await null; // espera o construtor terminar
    return Object.entries(models).map(([key, files]) => ({
      from: key.slice(0, 2),
      to: key.slice(2, 4),
      files: Object.fromEntries(Object.entries(files).map(([part, f]) => [part, { name: f.url, size: f.size, expectedSha256Hash: f.sha256 }])),
    }));
  }

  async fetch(url, checksum) {
    if (!/^[0-9a-f]{64}$/.test(checksum ?? '')) throw new Error('modelo sem impressão digital');
    const file = path.join(cacheDir, checksum);
    try {
      const data = await readFile(file);
      if (sha256(data) === checksum) return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    } catch {
      // ainda não baixado
    }
    send({ type: 'progress', id: currentId, status: 'downloading', message: 'Baixando o tradutor deste idioma (só na primeira vez)…' });
    // net.fetch usa a rede do Chromium: respeita o proxy e os certificados do sistema.
    const response = await net.fetch(url, { signal: AbortSignal.timeout(180_000) });
    if (!response.ok) throw new Error(`download falhou (${response.status})`);
    const data = Buffer.from(await response.arrayBuffer());
    if (sha256(data) !== checksum) throw new Error('arquivo do modelo não confere');
    await mkdir(cacheDir, { recursive: true });
    await writeFile(file + '.tmp', data);
    await rename(file + '.tmp', file);
    send({ type: 'progress', id: currentId, status: 'translating', message: 'Traduzindo…' });
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  }
}

function getTranslator() {
  if (!translator) {
    // Só valores simples aqui: estas opções são copiadas para a thread do tradutor.
    const backing = new BizuBacking({ downloadTimeout: 0 });
    translator = new BatchTranslator({ workers: 1, batchSize: 8 }, backing);
  }
  return translator;
}

process.parentPort.on('message', async ({ data }) => {
  if (data?.type === 'init') {
    cacheDir = String(data.cacheDir);
    models = data.models ?? {};
    return;
  }
  if (data?.type !== 'translate') return;
  const { id, from, to, html } = data;
  currentId = id;
  try {
    const t = getTranslator();
    const results = await Promise.all(
      html.map((text) => t.translate({ from, to, text, html: true, qualityScores: false }).then((r) => r.target.text)),
    );
    send({ type: 'result', id, html: results });
  } catch (error) {
    send({ type: 'error', id, message: String(error?.message ?? error) });
  }
});
