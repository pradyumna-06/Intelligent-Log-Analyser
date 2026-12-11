const { fork } = require('child_process');
const path = require('path');

const services = [
  { name: 'login-service', path: '../services/login-service/index.js' },
  { name: 'order-service', path: '../services/order-service/index.js' },
  { name: 'payment-service', path: '../services/payment-service/index.js' },
  { name: 'inventory-service', path: '../services/inventory-service/index.js' },
  { name: 'shipping-service', path: '../services/shipping-service/index.js' }
];

console.log('====================================================');
console.log('  Starting 5 Enterprise Microservices (Ports 4001-4005)');
console.log('====================================================');

const children = [];

services.forEach(srv => {
  const fullPath = path.resolve(__dirname, srv.path);
  const child = fork(fullPath, [], { stdio: 'inherit' });
  
  child.on('error', (err) => {
    console.error(`[Process:${srv.name}] Error:`, err);
  });
  
  child.on('exit', (code) => {
    console.warn(`[Process:${srv.name}] Exited with code ${code}`);
  });

  children.push(child);
});

process.on('SIGINT', () => {
  console.log('\nStopping all microservices...');
  children.forEach(c => c.kill('SIGINT'));
  process.exit(0);
});

process.on('SIGTERM', () => {
  children.forEach(c => c.kill('SIGTERM'));
  process.exit(0);
});
