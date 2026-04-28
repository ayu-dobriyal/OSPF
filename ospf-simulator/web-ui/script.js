// WebSocket Connection
let socket;
let network;
let nodesData = new vis.DataSet([]);
let edgesData = new vis.DataSet([]);

const container = document.getElementById('network-canvas');
const logOutput = document.getElementById('log-output');

// Initialize Vis-Network
const initNetwork = () => {
    const data = { nodes: nodesData, edges: edgesData };
    const options = {
        nodes: {
            shape: 'dot',
            size: 25,
            font: { size: 14, color: '#334155', face: 'Inter, sans-serif', strokeWidth: 4, strokeColor: '#ffffff' },
            color: { background: '#6366f1', border: '#4f46e5', highlight: { background: '#818cf8', border: '#6366f1' } },
            borderWidth: 2
        },
        edges: {
            width: 2,
            color: { color: '#cbd5e1', highlight: '#6366f1' },
            font: { align: 'top', size: 12, color: '#64748b' },
            smooth: { type: 'continuous' }
        },
        physics: { enabled: true, barnesHut: { gravitationalConstant: -2000, centralGravity: 0.3, springLength: 95 } },
        interaction: { hover: true, dragNodes: true, selectConnectedEdges: false }
    };
    network = new vis.Network(container, data, options);

    network.on("click", (params) => {
        if (params.nodes.length > 0) {
            const nodeId = params.nodes[0];
            openInspector(nodeId);
        } else {
            closeInspector();
        }
    });
};

const log = (msg) => {
    const div = document.createElement('div');
    div.className = 'mb-1 font-mono';
    div.innerHTML = `<span class="text-slate-500 text-[10px]">[${new Date().toLocaleTimeString()}]</span> ${msg}`;
    logOutput.appendChild(div);
    const term = document.getElementById('terminal');
    term.scrollTop = term.scrollHeight;
};

const connect = () => {
    socket = new WebSocket('ws://localhost:8080');
    socket.onopen = () => log('<span class="text-indigo-400">WebSocket connected.</span>');
    socket.onmessage = (event) => {
        const data = JSON.parse(event.data);
        if (data.type === 'topology_update') {
            updateGraph(data.nodes, data.edges, data.stats);
        } else if (data.type === 'log') {
            log(data.message);
        } else if (data.type === 'shortest_path_result') {
            if (data.path && data.path.length > 1) {
                highlightPathSequentially(data.path);
            } else {
                log('<span class="text-rose-500 font-bold">ROUTING ERROR: Destination unreachable.</span>');
                resetEdgeStyles();
            }
        } else if (data.type === 'router_state_result') {
            renderInspectorData(data.state);
        }
    };
    socket.onclose = () => {
        log('<span class="text-rose-400">WebSocket lost. Retrying...</span>');
        setTimeout(connect, 2000);
    };
};

const updateGraph = (nodes, edges, stats) => {
    // Update Stats Overlay
    if (stats) {
        document.getElementById('stat-routers').innerText = stats.routerCount;
        document.getElementById('stat-links').innerText = stats.linkCount;
        const statusEl = document.getElementById('stat-status');
        statusEl.innerText = 'CONVERGING...';
        statusEl.className = 'text-[10px] font-bold text-amber-500 mt-2 bg-amber-50 px-2 py-1 rounded animate-pulse';
        setTimeout(() => {
            statusEl.innerText = 'SYNCED';
            statusEl.className = 'text-[10px] font-bold text-emerald-500 mt-2 bg-emerald-50 px-2 py-1 rounded';
        }, 1000);
    }

    // 1. Force remove nodes that are not in the backend list
    const incomingNodeIds = nodes.map(n => n.id);
    nodesData.getIds().forEach(id => {
        if (!incomingNodeIds.includes(id)) {
            nodesData.remove(id);
        }
    });

    // 2. Add or Update Nodes
    nodes.forEach((n, index) => {
        const existing = nodesData.get(n.id);
        if (!existing) {
            nodesData.add({ id: n.id, label: n.id });
        }
    });

    // 3. Rebuild Edges
    edgesData.clear();
    edges.forEach(e => {
        const isBroken = e.status === 'DOWN';
        edgesData.add({
            id: `${e.source}-${e.target}`,
            from: e.source,
            to: e.target,
            label: isBroken ? 'DOWN' : `${e.cost}`,
            color: { color: isBroken ? '#f43f5e' : '#cbd5e1' },
            width: isBroken ? 3 : 2,
            dashes: isBroken,
            font: { color: isBroken ? '#f43f5e' : '#64748b' }
        });
    });
};

const openInspector = (id) => {
    document.getElementById('inspect-id').innerText = id;
    document.getElementById('inspector').style.transform = 'translateX(0)';
    socket.send(JSON.stringify({ type: 'get_router_state', id }));
};

const closeInspector = () => {
    document.getElementById('inspector').style.transform = 'translateX(-120%)';
    network.unselectAll();
};

const renderInspectorData = (state) => {
    if (!state) return;
    
    const lsdbEl = document.getElementById('inspect-lsdb');
    lsdbEl.innerHTML = '';
    Object.entries(state.lsdb).forEach(([adv, links]) => {
        const div = document.createElement('div');
        div.className = 'p-2 bg-slate-50 rounded border border-slate-100';
        div.innerHTML = `<div class="font-bold text-indigo-600">LSA from ${adv}</div>`;
        Object.entries(links).forEach(([target, cost]) => {
            div.innerHTML += `<div class="flex justify-between text-slate-500"><span>→ ${target}</span><span>cost: ${cost}</span></div>`;
        });
        lsdbEl.appendChild(div);
    });

    const ribEl = document.getElementById('inspect-rib');
    ribEl.innerHTML = '';
    const table = document.createElement('table');
    table.className = 'w-full text-left border-collapse';
    table.innerHTML = `<thead><tr class="text-slate-400 border-b border-slate-100"><th class="pb-1">Dest</th><th class="pb-1">Cost</th><th class="pb-1">Next Hop</th></tr></thead><tbody></tbody>`;
    const tbody = table.querySelector('tbody');
    Object.entries(state.rib).forEach(([dest, info]) => {
        const row = document.createElement('tr');
        row.className = 'border-b border-slate-50 last:border-0';
        row.innerHTML = `<td class="py-1 font-bold">${dest}</td><td class="py-1">${info.cost}</td><td class="py-1 text-indigo-500">${info.via}</td>`;
        tbody.appendChild(row);
    });
    ribEl.appendChild(table);
};

const resetEdgeStyles = () => {
    const allEdges = edgesData.get();
    allEdges.forEach(e => {
        const isBroken = e.label === 'DOWN';
        edgesData.update({ 
            id: e.id, 
            color: { color: isBroken ? '#f43f5e' : '#cbd5e1' }, 
            width: isBroken ? 3 : 2,
            arrows: ''
        });
    });
};

const highlightPathSequentially = async (path) => {
    resetEdgeStyles();
    const allEdges = edgesData.get();
    
    const animateSinglePacket = async (delay) => {
        await new Promise(r => setTimeout(r, delay));
        const packet = document.createElement('div');
        packet.className = 'packet';
        packet.style.display = 'block';
        document.getElementById('canvas-wrapper').appendChild(packet);

        for (let i = 0; i < path.length - 1; i++) {
            const u = path[i];
            const v = path[i+1];
            const posU = network.canvasToDOM(network.getPositions([u])[u]);
            const posV = network.canvasToDOM(network.getPositions([v])[v]);
            
            // Highlight only for the first packet to avoid redundant updates
            if (delay === 0) {
                const edge = allEdges.find(e => (e.from === u && e.to === v) || (e.from === v && e.to === u));
                if (edge) {
                    nodesData.update({ id: u, color: { background: '#10b981', border: '#059669' } });
                    edgesData.update({ id: edge.id, color: { color: '#10b981' }, width: 6, arrows: { to: { enabled: true, scaleFactor: 0.5 } } });
                }
            }

            await gsap.fromTo(packet, 
                { left: posU.x - 4, top: posU.y - 4 },
                { left: posV.x - 4, top: posV.y - 4, duration: 0.5, ease: "none" }
            );
        }
        
        if (delay === 0) {
            nodesData.update({ id: path[path.length - 1], color: { background: '#10b981', border: '#059669' } });
        }
        
        gsap.to(packet, { opacity: 0, scale: 0.5, duration: 0.2, onComplete: () => packet.remove() });
    };

    // Launch 5 packets in a stream
    const packetPromises = [];
    for (let i = 0; i < 5; i++) {
        packetPromises.push(animateSinglePacket(i * 150));
    }

    await Promise.all(packetPromises);

    setTimeout(() => {
        path.forEach(id => {
            nodesData.update({ id, color: { background: '#6366f1', border: '#4f46e5' } });
        });
    }, 1500);
};

const addNode = () => {
    const input = document.getElementById('router-id');
    const id = input.value.trim().toUpperCase();
    if (id) {
        socket.send(JSON.stringify({ type: 'add_node', id }));
        input.value = '';
    }
};

const removeNode = () => {
    const input = document.getElementById('router-id');
    const id = input.value.trim().toUpperCase();
    if (id) {
        socket.send(JSON.stringify({ type: 'remove_node', id }));
        input.value = '';
    }
};

const clearTopology = () => {
    nodesData.clear();
    edgesData.clear();
    logOutput.innerHTML = '';
    log('<span class="text-rose-400 font-bold">SYSTEM WIPE: All memory cleared.</span>');
    socket.send(JSON.stringify({ type: 'clear_topology' }));
};

const addLink = () => {
    const s = document.getElementById('link-src').value.trim().toUpperCase();
    const t = document.getElementById('link-tgt').value.trim().toUpperCase();
    const c = document.getElementById('link-cost').value;
    if (s && t) socket.send(JSON.stringify({ type: 'add_link', source: s, target: t, cost: c }));
};

const cutLink = () => {
    const s = document.getElementById('link-src').value.trim().toUpperCase();
    const t = document.getElementById('link-tgt').value.trim().toUpperCase();
    if (s && t) socket.send(JSON.stringify({ type: 'cut_link', source: s, target: t }));
};

const loadTopology = (name) => {
    nodesData.clear();
    edgesData.clear();
    socket.send(JSON.stringify({ type: 'load_topology', name }));
};

const getShortestPath = () => {
    const s = document.getElementById('path-src').value.trim().toUpperCase();
    const t = document.getElementById('path-tgt').value.trim().toUpperCase();
    if (s && t) socket.send(JSON.stringify({ type: 'get_shortest_path', start: s, end: t }));
};

initNetwork();
connect();
