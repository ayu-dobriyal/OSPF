const { WebSocketServer } = require('ws');
const { SimulatorEngine } = require('./engine');

const wss = new WebSocketServer({ port: 8080 });
console.log('OSPF WebSocket Server running on ws://localhost:8080');

// Initialize the OSPF Engine
const engine = new SimulatorEngine(
  (topology) => broadcast({ type: 'topology_update', ...topology }),
  (logMsg) => broadcast({ type: 'log', message: logMsg })
);

function broadcast(data) {
  const message = JSON.stringify(data);
  wss.clients.forEach((client) => {
    if (client.readyState === 1) { // OPEN
      client.send(message);
    }
  });
}

wss.on('connection', (ws) => {
  console.log('Frontend connected.');
  
  // Send initial state
  engine.triggerUpdate();

  ws.on('message', (message) => {
    try {
      const action = JSON.parse(message);
      console.log('Received action:', action);

      switch (action.type) {
        case 'add_node':
          engine.addRouter(action.id);
          break;
        case 'add_link':
          engine.addLink(action.source, action.target, parseInt(action.cost) || 1);
          break;
        case 'remove_node':
          engine.removeRouter(action.id);
          break;
        case 'clear_topology':
          engine.clearTopology();
          break;
        case 'cut_link':
          engine.removeLink(action.source, action.target);
          break;
        case 'load_topology':
          engine.loadTopology(action.name);
          break;
        case 'get_shortest_path':
          const path = engine.getShortestPath(action.start || 'R1', action.end);
          ws.send(JSON.stringify({ type: 'shortest_path_result', path }));
          break;
        case 'get_router_state':
          const state = engine.getRouterState(action.id);
          ws.send(JSON.stringify({ type: 'router_state_result', state }));
          break;
        default:
          console.warn('Unknown action type:', action.type);
      }
    } catch (err) {
      console.error('Error processing message:', err);
    }
  });

  ws.on('close', () => {
    console.log('Frontend disconnected.');
  });
});
