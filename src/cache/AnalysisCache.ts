import * as fs from 'fs';

/**
 * Tracks per-file mtimes so JavaScriptTypeScriptAdapter can refresh just the files that changed
 * since the last analysis instead of rebuilding the whole project graph on every command invocation.
 */
export class AnalysisCache {
  private mtimes = new Map<string, number>();

  hasChanged(filePath: string): boolean {
    let mtime: number;
    try {
      mtime = fs.statSync(filePath).mtimeMs;
    } catch {
      return true;
    }
    const prev = this.mtimes.get(filePath);
    return prev === undefined || prev !== mtime;
  }

  markFresh(filePath: string): void {
    try {
      this.mtimes.set(filePath, fs.statSync(filePath).mtimeMs);
    } catch {
      this.mtimes.delete(filePath);
    }
  }

  forget(filePath: string): void {
    this.mtimes.delete(filePath);
  }

  clear(): void {
    this.mtimes.clear();
  }
}
