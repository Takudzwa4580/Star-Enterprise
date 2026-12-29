// Emulators only. Never initialize live balances.
import { client, close } from './emulator-client.mjs';
const owner = await client('owner');
await owner.call('manageFinance', { action: 'initialize', requestId: 'seed-accounts' });
for (const accountId of ['USD_CASH', 'USD_ONLINE'])
  await owner.call('manageFinance', { action: 'open', accountId, usdMinor: 100000, requestId: 'seed-' + accountId });
await close();
process.exit(0);
