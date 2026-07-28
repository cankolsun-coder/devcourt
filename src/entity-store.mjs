import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export class JsonEntityStore {
  constructor(filePath, collectionName, { maximumEntries = 500 } = {}) {
    this.filePath = path.resolve(filePath); this.collectionName = collectionName; this.maximumEntries = maximumEntries; this.writeQueue = Promise.resolve();
  }
  async readAll() {
    try {
      const payload = JSON.parse(await readFile(this.filePath, 'utf8'));
      return Array.isArray(payload[this.collectionName]) ? payload[this.collectionName] : [];
    } catch (error) { if (error?.code === 'ENOENT') return []; throw error; }
  }
  async get(id) { return (await this.readAll()).find((item) => item.id === id) ?? null; }
  async save(entity) {
    const operation = this.writeQueue.then(async () => {
      const entries = await this.readAll(); const index = entries.findIndex((item) => item.id === entity.id);
      const saved = { ...entity, updatedAt: new Date().toISOString() };
      if (index === -1) entries.push(saved); else entries[index] = saved;
      await this.#write(entries.slice(-this.maximumEntries)); return saved;
    });
    this.writeQueue = operation.catch(() => undefined); return operation;
  }
  async remove(id) {
    const entries = await this.readAll(); const next = entries.filter((item) => item.id !== id);
    if (next.length === entries.length) return false; await this.#write(next); return true;
  }
  async #write(entries) {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const temporary = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temporary, `${JSON.stringify({ schemaVersion: 1, [this.collectionName]: entries }, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    await rename(temporary, this.filePath);
  }
}
