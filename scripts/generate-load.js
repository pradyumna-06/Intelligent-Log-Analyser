const axios = require('axios');
const { getDownstreamHeaders } = require('../shared/correlation');

const RPS = parseInt(process.env.RPS || '15', 10);
const DURATION_SEC = parseInt(process.env.DURATION || '30', 10);
const SIMULATE_FAULT = process.env.FAULT || null; // 'timeout', 'inventory_stockout', 'shipping_carrier_failure'

console.log('====================================================');
console.log(`  Generating synthetic traffic: ${RPS} req/s for ${DURATION_SEC}s`);
if (SIMULATE_FAULT) console.log(`  Injecting fault scenario: ${SIMULATE_FAULT}`);
console.log('====================================================');

let totalSent = 0;
let totalSuccess = 0;
let totalFailed = 0;

const intervalMs = Math.floor(1000 / RPS);
const startTime = Date.now();

const timer = setInterval(async () => {
  const elapsed = (Date.now() - startTime) / 1000;
  if (elapsed >= DURATION_SEC) {
    clearInterval(timer);
    console.log('\n====================================================');
    console.log(`  Load Generation Finished!`);
    console.log(`  Total: ${totalSent} | Success: ${totalSuccess} | Failed: ${totalFailed}`);
    console.log('====================================================');
    return;
  }

  totalSent++;
  const userId = `U${Math.floor(10000 + Math.random() * 90000)}`;
  const orderId = `ORD${Math.floor(1000 + Math.random() * 9000)}`;
  const headers = getDownstreamHeaders({ 'x-user-id': userId, 'x-order-id': orderId });

  try {
    const res = await axios.post('http://localhost:4001/api/user/checkout', {
      userId,
      orderId,
      items: [{ productId: 'SKU-772', quantity: 2, price: 99 }],
      totalAmount: 198,
      simulateFault: SIMULATE_FAULT
    }, { headers, timeout: 5000 });

    totalSuccess++;
    process.stdout.write('.');
  } catch (err) {
    totalFailed++;
    process.stdout.write('x');
  }
}, intervalMs);
