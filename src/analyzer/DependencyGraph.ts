import { EdgeKind, GraphEdge, GraphNode, NodeKind } from './types';

/**
 * Plain in-memory directed graph. Node ids are stable strings (absolute file paths for File
 * nodes, `${filePath}#${symbolName}` for Symbol nodes). Kept intentionally simple -- this is
 * rebuilt/patched by ProjectAnalyzer + AnalysisCache, not persisted to disk in Phase 1.
 */
export class DependencyGraph {
  private nodes = new Map<string, GraphNode>();
  private outEdges = new Map<string, GraphEdge[]>();
  private inEdges = new Map<string, GraphEdge[]>();

  addNode(node: GraphNode): void {
    this.nodes.set(node.id, node);
    if (!this.outEdges.has(node.id)) this.outEdges.set(node.id, []);
    if (!this.inEdges.has(node.id)) this.inEdges.set(node.id, []);
  }

  addEdge(edge: GraphEdge): void {
    if (!this.nodes.has(edge.from) || !this.nodes.has(edge.to)) {
      // Silently ignore dangling edges rather than throwing -- callers may add edges
      // discovered before both endpoints are known during incremental updates.
      return;
    }
    this.outEdges.get(edge.from)!.push(edge);
    this.inEdges.get(edge.to)!.push(edge);
  }

  getNode(id: string): GraphNode | undefined {
    return this.nodes.get(id);
  }

  hasNode(id: string): boolean {
    return this.nodes.has(id);
  }

  removeNode(id: string): void {
    const outs = this.outEdges.get(id) ?? [];
    for (const e of outs) {
      const peers = this.inEdges.get(e.to);
      if (peers) this.inEdges.set(e.to, peers.filter((p) => p !== e));
    }
    const ins = this.inEdges.get(id) ?? [];
    for (const e of ins) {
      const peers = this.outEdges.get(e.from);
      if (peers) this.outEdges.set(e.from, peers.filter((p) => p !== e));
    }
    this.nodes.delete(id);
    this.outEdges.delete(id);
    this.inEdges.delete(id);
  }

  /** Drops every outgoing edge from `id` (used before re-linking a refreshed file's imports). */
  clearOutEdges(id: string): void {
    const outs = this.outEdges.get(id) ?? [];
    for (const e of outs) {
      const peers = this.inEdges.get(e.to);
      if (peers) this.inEdges.set(e.to, peers.filter((p) => p !== e));
    }
    this.outEdges.set(id, []);
  }

  getOutEdges(id: string, kind?: EdgeKind): GraphEdge[] {
    const edges = this.outEdges.get(id) ?? [];
    return kind ? edges.filter((e) => e.kind === kind) : edges;
  }

  getInEdges(id: string, kind?: EdgeKind): GraphEdge[] {
    const edges = this.inEdges.get(id) ?? [];
    return kind ? edges.filter((e) => e.kind === kind) : edges;
  }

  /** Files that directly import the given file id. */
  getDirectDependents(fileId: string): GraphNode[] {
    return this.getInEdges(fileId, 'imports')
      .map((e) => this.nodes.get(e.from))
      .filter((n): n is GraphNode => !!n);
  }

  /** Files the given file id directly imports. */
  getDirectDependencies(fileId: string): GraphNode[] {
    return this.getOutEdges(fileId, 'imports')
      .map((e) => this.nodes.get(e.to))
      .filter((n): n is GraphNode => !!n);
  }

  /** One hop beyond direct dependents -- "who imports the files that import this". */
  getIndirectPreview(fileId: string): GraphNode[] {
    const direct = this.getDirectDependents(fileId);
    const seen = new Set<string>([fileId, ...direct.map((n) => n.id)]);
    const indirect: GraphNode[] = [];
    for (const d of direct) {
      for (const n of this.getDirectDependents(d.id)) {
        if (!seen.has(n.id)) {
          seen.add(n.id);
          indirect.push(n);
        }
      }
    }
    return indirect;
  }

  nodesByKind(kind: NodeKind): GraphNode[] {
    return [...this.nodes.values()].filter((n) => n.kind === kind);
  }

  get size(): number {
    return this.nodes.size;
  }

  clear(): void {
    this.nodes.clear();
    this.outEdges.clear();
    this.inEdges.clear();
  }
}
