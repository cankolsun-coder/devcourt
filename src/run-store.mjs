import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export class JsonRunStore {
  constructor(filePath) {
    this.filePath = path.resolve(filePath);
    this.writeQueue = Promise.resolve();
  }

  async readAll() {
    try {
      const raw = await readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed.runs) ? parsed.runs : [];
    } catch (error) {
      if (error?.code === 'ENOENT') return [];
      throw error;
    }
  }

  async latest(projectId = null, ref = null) {
    const runs = await this.readAll();
    return [...runs].reverse().find((run) => {
      if (projectId && run.projectId !== projectId) return false;
      if (ref && (run.source?.ref ?? null) !== ref) return false;
      return true;
    }) ?? null;
  }

  async save(run) {
    const operation = this.writeQueue.then(async () => {
      const runs = await this.readAll();
      const index = runs.findIndex((item) => item.id === run.id);
      const saved = { ...run, updatedAt: new Date().toISOString() };
      if (index === -1) runs.push(saved);
      else runs[index] = saved;
      await this.#write(runs.slice(-100));
      return saved;
    });
    this.writeQueue = operation.catch(() => undefined);
    return operation;
  }

  async #write(runs) {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const temporary = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(temporary, `${JSON.stringify({ schemaVersion: 1, runs }, null, 2)}\n`, 'utf8');
    await rename(temporary, this.filePath);
  }
}
