import path from 'node:path';

export class LocalRepositoryProvider {
  constructor(rootPath) {
    this.rootPath = path.resolve(rootPath);
  }
  get id() { return 'local'; }
  async checkoutReadOnly() {
    return { provider: this.id, rootPath: this.rootPath, cleanup: async () => undefined };
  }
}
