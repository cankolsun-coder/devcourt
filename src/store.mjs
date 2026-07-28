import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export class JsonCaseStore {
  constructor(filePath) {
    this.filePath = path.resolve(filePath);
  }

  async readAll() {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed.cases) ? parsed.cases : [];
    } catch (error) {
      if (error?.code === 'ENOENT') return [];
      throw error;
    }
  }

  async upsert(courtCase) {
    const cases = await this.readAll();
    const index = cases.findIndex((item) => item.id === courtCase.id);
    const nextCase = { ...courtCase, updatedAt: new Date().toISOString() };
    if (index === -1) cases.push(nextCase);
    else cases[index] = nextCase;
    await this.#write(cases);
    return nextCase;
  }

  async #write(cases) {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temporaryPath, `${JSON.stringify({ schemaVersion: 1, cases }, null, 2)}\n`, 'utf8');
    await rename(temporaryPath, this.filePath);
  }
}
