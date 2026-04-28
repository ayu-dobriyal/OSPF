/**
 * OSPF Simulation Engine
 * Core logic for Link State Advertisements, Interfaces, Routers, and Dijkstra's algorithm.
 */

class LSA {
  constructor(advRouter, seqNum, links, sessionId) {
    this.advRouter = advRouter;
    this.seqNum = seqNum;
    this.links = links;
    this.sessionId = sessionId;
    this.timestamp = Date.now();
  }
}

class Interface {
  constructor(routerId, neighborId, cost) {
    this.routerId = routerId;
    this.neighborId = neighborId;
    this.cost = cost;
    this.status = 'UP';
  }
}

class Router {
  constructor(id, simulator) {
    this.id = id;
    this.simulator = simulator;
    this.lsdb = new Map();
    this.interfaces = new Map();
    this.seqNum = 0;
  }

  addInterface(neighborId, cost) {
    this.interfaces.set(neighborId, new Interface(this.id, neighborId, cost));
    this.generateLSA();
  }

  removeInterface(neighborId) {
    if (this.interfaces.has(neighborId)) {
        this.interfaces.delete(neighborId);
        this.generateLSA();
    }
  }

  generateLSA() {
    this.seqNum++;
    const links = {};
    for (const [neighborId, iface] of this.interfaces) {
      if (iface.status === 'UP') {
        links[neighborId] = iface.cost;
      }
    }
    const lsa = new LSA(this.id, this.seqNum, links, this.simulator.sessionId);
    this.lsdb.set(this.id, lsa);
    this.floodLSA(lsa, null);
  }

  floodLSA(lsa, fromNeighborId) {
    for (const neighborId of this.interfaces.keys()) {
      if (neighborId !== fromNeighborId) {
        this.simulator.scheduleTransmission(this.id, neighborId, lsa);
      }
    }
  }

  receiveLSA(lsa) {
    if (lsa.sessionId !== this.simulator.sessionId) return false;
    const existingLsa = this.lsdb.get(lsa.advRouter);
    if (!existingLsa || lsa.seqNum > existingLsa.seqNum) {
      this.lsdb.set(lsa.advRouter, lsa);
      return true;
    }
    return false;
  }
}

class SimulatorEngine {
  constructor(onUpdate, onLog) {
    this.routers = new Map();
    this.onUpdate = onUpdate;
    this.onLog = onLog;
    this.sessionId = Date.now();
  }

  log(msg) {
    if (this.onLog) this.onLog(msg);
  }

  addRouter(id, silent = false) {
    const upperId = id.toString().trim().toUpperCase();
    if (!upperId) return false;
    if (!this.routers.has(upperId)) {
      this.routers.set(upperId, new Router(upperId, this));
      this.log(`System: Router ${upperId} initialized.`);
      if (!silent) this.triggerUpdate();
      return true;
    }
    return false;
  }

  removeRouter(id) {
    const upperId = id.toString().trim().toUpperCase();
    if (this.routers.has(upperId)) {
      this.routers.delete(upperId);
      // Clean up neighbors
      for (const router of this.routers.values()) {
        if (router.interfaces.has(upperId)) {
          router.removeInterface(upperId);
          router.generateLSA(); // Force neighbors to update LSDB
        }
      }
      this.log(`System: Router ${upperId} and its links purged.`);
      this.triggerUpdate();
      return true;
    }
    this.log(`Error: Cannot delete ${upperId} - Not found.`);
    return false;
  }

  addLink(u, v, cost) {
    const src = u.toString().trim().toUpperCase();
    const tgt = v.toString().trim().toUpperCase();
    if (!src || !tgt || src === tgt) return;

    this.addRouter(src, true);
    this.addRouter(tgt, true);
    
    const rU = this.routers.get(src);
    const rV = this.routers.get(tgt);
    
    rU.addInterface(tgt, parseInt(cost) || 1);
    rV.addInterface(src, parseInt(cost) || 1);
    
    this.log(`Network: Connected ${src} to ${tgt} (Cost: ${cost}).`);
    this.triggerUpdate();
  }

  clearTopology() {
    this.sessionId = Date.now();
    this.routers.clear();
    this.log("NETWORK HARD RESET: Logic and LSDBs cleared.");
    this.triggerUpdate();
  }

  scheduleTransmission(from, to, lsa) {
    setTimeout(() => {
      if (lsa.sessionId !== this.sessionId) return;
      const target = this.routers.get(to);
      if (target && this.routers.has(from)) {
        if (target.receiveLSA(lsa)) {
          target.floodLSA(lsa, from);
          this.triggerUpdate();
        }
      }
    }, 40);
  }

  removeLink(u, v) {
    const src = u.toString().trim().toUpperCase();
    const tgt = v.toString().trim().toUpperCase();
    const rU = this.routers.get(src);
    const rV = this.routers.get(tgt);
    if (rU) rU.removeInterface(tgt);
    if (rV) rV.removeInterface(src);
    this.log(`Network: Link ${src} <-> ${tgt} removed.`);
    this.triggerUpdate();
  }

  getRouterState(id) {
    const router = this.routers.get(id.toString().toUpperCase());
    if (!router) return null;

    const lsdb = {};
    for (const [advId, lsa] of router.lsdb) {
        lsdb[advId] = lsa.links;
    }

    // Calculate full RIB for this specific router
    const rib = {};
    const start = router.id;
    const distances = {};
    const nodes = Array.from(router.lsdb.keys());
    nodes.forEach(n => distances[n] = Infinity);
    distances[start] = 0;
    const q = new Set(nodes);

    while (q.size > 0) {
        let u = null;
        for (const n of q) if (u === null || distances[n] < distances[u]) u = n;
        if (u === null || distances[u] === Infinity) break;
        q.delete(u);
        const lsa = router.lsdb.get(u);
        if (!lsa) continue;
        for (const [v, cost] of Object.entries(lsa.links)) {
            if (!nodes.includes(v)) continue;
            const alt = distances[u] + cost;
            if (alt < distances[v]) {
                distances[v] = alt;
                rib[v] = { cost: alt, via: u === start ? v : u }; 
            }
        }
    }

    return { id: router.id, lsdb, rib };
  }

  triggerUpdate() {
    const nodes = Array.from(this.routers.keys()).map(id => ({ id, label: id }));
    const edges = [];
    const seen = new Set();
    for (const [uId, router] of this.routers) {
      for (const [vId, iface] of router.interfaces) {
        const key = [uId, vId].sort().join('-');
        if (!seen.has(key)) {
          edges.push({ source: uId, target: vId, cost: iface.cost, status: iface.status });
          seen.add(key);
        }
      }
    }
    const stats = {
        routerCount: nodes.length,
        linkCount: edges.length
    };
    if (this.onUpdate) this.onUpdate({ nodes, edges, stats });
  }

  getShortestPath(s, t) {
    const start = s.toString().toUpperCase();
    const end = t.toString().toUpperCase();
    const router = this.routers.get(start);
    if (!router) return [];
    
    const distances = {};
    const previous = {};
    const nodes = Array.from(router.lsdb.keys());
    const q = new Set(nodes);
    nodes.forEach(n => { distances[n] = Infinity; previous[n] = null; });
    if (distances[start] === undefined) return [];
    distances[start] = 0;

    while (q.size > 0) {
      let u = null;
      for (const n of q) if (u === null || distances[n] < distances[u]) u = n;
      if (u === null || distances[u] === Infinity) break;
      q.delete(u);
      const lsa = router.lsdb.get(u);
      if (!lsa) continue;
      for (const [v, cost] of Object.entries(lsa.links)) {
        if (!nodes.includes(v)) continue;
        const alt = distances[u] + cost;
        if (alt < distances[v]) { distances[v] = alt; previous[v] = u; }
      }
    }
    const path = [];
    let curr = end;
    while (curr) { path.unshift(curr); curr = previous[curr]; }
    if (path[0] === start) {
      this.log(`Routing: ${path.join(' → ')} (Cost: ${distances[end]})`);
      return path;
    }
    return [];
  }

  loadTopology(type) {
    this.clearTopology();
    switch (type) {
      case 'Star':
        this.addRouter('R1', true);
        for (let i = 2; i <= 6; i++) this.addLink('R1', `R${i}`, 5);
        break;
      case 'Mesh':
        ['R1', 'R2', 'R3', 'R4', 'R5'].forEach(r => this.addRouter(r, true));
        this.addLink('R1', 'R2', 2); this.addLink('R1', 'R3', 4);
        this.addLink('R2', 'R3', 1); this.addLink('R2', 'R4', 7);
        this.addLink('R3', 'R4', 3); this.addLink('R3', 'R5', 2);
        this.addLink('R4', 'R5', 5);
        break;
      case 'Ring':
        for (let i = 1; i <= 6; i++) this.addLink(`R${i}`, `R${i === 6 ? 1 : i + 1}`, 2);
        break;
      case 'Line':
        for (let i = 1; i < 6; i++) this.addLink(`R${i}`, `R${i + 1}`, 1);
        break;
    }
    this.triggerUpdate();
  }
}

module.exports = { SimulatorEngine };
