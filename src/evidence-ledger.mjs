import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { canonicalJson, sha256 } from './hash.mjs';

export class FileEvidenceLedger {
  constructor(filePath) {
    this.filePath = path.resolve(filePath);
    this.writeQueue = Promise.resolve();
  }

  async readAll() {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      if (!raw.trim()) return [];
      return raw.trim().split('\n').map((line, index) => {
        try {
          return JSON.parse(line);
        } catch (error) {
          throw new Error(`Invalid evidence ledger JSON at line ${index + 1}: ${error.message}`);
        }
      });
    } catch (error) {
      if (error?.code === 'ENOENT') return [];
      throw error;
    }
  }

  async append({ type, actor = 'system', caseId = null, payload = {} }) {
    const operation = this.writeQueue.then(async () => {
      const entries = await this.readAll();
      const previous = entries.at(-1) ?? null;
      const unsigned = {
        sequence: entries.length + 1,
        id: randomUUID(),
        type: requiredString(type, 'type'),
        actor: requiredString(actor, 'actor'),
        caseId: caseId || null,
        payload,
        previousHash: previous?.hash ?? null,
        createdAt: new Date().toISOString()
      };
      const entry = { ...unsigned, hash: sha256(canonicalJson(unsigned)) };
      entries.push(entry);
      await this.#write(entries);
      return entry;
    });
    this.writeQueue = operation.catch(() => undefined);
    return operation;
  }

  async verify() {
    const entries = await this.readAll();
    const errors = [];
    let expectedPrevious = null;

    entries.forEach((entry, index) => {
      const { hash, ...unsigned } = entry;
      const expectedHash = sha256(canonicalJson(unsigned));
      if (entry.sequence !== index + 1) errors.push({ sequence: index + 1, code: 'SEQUENCE_MISMATCH' });
      if (entry.previousHash !== expectedPrevious) errors.push({ sequence: index + 1, code: 'PREVIOUS_HASH_MISMATCH' });
      if (hash !== expectedHash) errors.push({ sequence: index + 1, code: 'ENTRY_HASH_MISMATCH' });
      expectedPrevious = hash;
    });

    return {
      valid: errors.length === 0,
      entries: entries.length,
      headHash: entries.at(-1)?.hash ?? null,
      errors
    };
  }

  async #write(entries) {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const temporary = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    const body = entries.map((entry) => JSON.stringify(entry)).join('\n');
    await writeFile(temporary, body ? `${body}\n` : '', 'utf8');
    await rename(temporary, this.filePath);
  }
}

function requiredString(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new TypeError(`${label} must be a non-empty string`);
  return value.trim();
}
